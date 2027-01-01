"""Atomic admission for authenticated model calls, separate from telemetry."""

from dataclasses import dataclass, field, replace
from datetime import datetime, time, timedelta, timezone
from functools import lru_cache
from math import ceil
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import case, create_engine, func, select, update
from sqlalchemy.orm import sessionmaker

from ..core.config import settings
from ..models import database as m


class AiPolicyError(HTTPException):
    def __init__(self, code, status, *, package=None, version=None, kind=None,
                 limit=None, used=None, reset=None, fallback=False, now=None):
        self.fallback = fallback
        headers = {"Retry-After": str(max(1, ceil((reset - now).total_seconds())))} if reset and now else None
        super().__init__(status, detail={
            "code": code, "package": {"code": package, "version": version},
            "limit": {"kind": kind, "value": limit} if kind else None,
            "used": used, "reset_at": reset.isoformat() if reset else None,
        }, headers=headers)


@dataclass(frozen=True)
class ModelCall:
    provider: str
    model: str
    inputs: str | list[dict]
    output: int
    context: int | None = None
    embedding: bool = False
    input_bound: int | None = None
    enforce_output: bool = field(default=False, compare=False)

    @property
    def upper_bound(self):
        return input_upper(self) + self.output


@dataclass(frozen=True)
class Admission:
    call: ModelCall
    entry_id: object = None
    user_id: int | None = None


def now_utc():
    return datetime.now(timezone.utc)


@lru_cache(maxsize=1)
def sessions():
    # A separate pool prevents model calls waiting on a pool occupied by their parent requests.
    if settings.database_url in {"sqlite://", "sqlite:///:memory:"}:
        from ..core.database import SessionLocal
        return SessionLocal
    sqlite = settings.database_url.startswith("sqlite")
    engine = create_engine(settings.database_url, connect_args={"check_same_thread": False} if sqlite else {},
                           pool_pre_ping=True, pool_size=5, max_overflow=5, pool_timeout=5)
    return sessionmaker(engine, autoflush=False)


def account_lock(db, user_id):
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(m.User).where(m.User.id == user_id)
                   .values(updated_at=m.User.updated_at).execution_options(synchronize_session=False))
    return db.scalar(select(m.User).where(m.User.id == user_id).with_for_update(key_share=True)
                     .execution_options(populate_existing=True))


def input_upper(call):
    if call.input_bound is not None:
        return call.input_bound
    if isinstance(call.inputs, str):
        return len(call.inputs.encode("utf-8")) + (0 if call.embedding else 64)
    return 64 + sum(16 + len(str(row.get("content", "")).encode("utf-8")) for row in call.inputs)


def fit(call, limit, truncate):
    if limit is None or call.upper_bound <= limit:
        return call
    if not truncate or call.input_bound is not None:
        return None
    minimum = 0 if call.embedding else 1
    if call.output < minimum:
        return None
    input_cap = limit - minimum
    inputs = call.inputs
    if input_upper(call) > input_cap:
        if isinstance(inputs, str):
            budget = input_cap - (0 if call.embedding else 64)
            if budget <= 0:
                return None
            inputs = inputs.encode("utf-8")[:budget].decode("utf-8", errors="ignore")
        else:
            inputs = [dict(message) for message in inputs]
            over = input_upper(call) - input_cap
            for item in inputs:
                if over <= 0:
                    break
                if item.get("role") != "user" or not isinstance(item.get("content"), str):
                    continue
                content = item["content"].encode("utf-8")
                retained = content[:max(0, len(content) - over)].decode("utf-8", errors="ignore")
                over -= len(content) - len(retained.encode("utf-8"))
                item["content"] = retained
            if over > 0 or not any(item.get("role") == "user" and item.get("content") for item in inputs):
                return None
    updated = replace(call, inputs=inputs)
    available = limit - input_upper(updated)
    return replace(updated, output=min(call.output, available)) if available >= minimum else None


def calendar(now):
    zone = ZoneInfo(settings.app_timezone)
    day = now.astimezone(zone).date()
    month = day.replace(day=1)
    next_month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    return day, month, datetime.combine(day + timedelta(days=1), time.min, zone), datetime.combine(next_month, time.min, zone)


def token_totals(db, user_id, day, month):
    entry = m.AiQuotaEntry
    today, monthly = db.execute(select(
        func.coalesce(func.sum(case((entry.day == day, entry.charged_tokens), else_=0)), 0),
        func.coalesce(func.sum(entry.charged_tokens), 0),
    ).where(entry.user_id == user_id, entry.day.between(month, day), entry.kind.in_(("call", "baseline")))).one()
    return int(today), int(monthly)


def recent_calls(db, user_id, kind, now):
    row = m.AiQuotaEntry
    return db.execute(select(func.count(), func.min(row.started_at)).where(
        row.user_id == user_id, row.kind == kind, row.started_at > now - timedelta(minutes=1))).one()


def add_entry(db, user_id, day, now, feature, kind, reserved=0, violation=None):
    row = m.AiQuotaEntry(user_id=user_id, day=day, started_at=now, feature=feature, kind=kind,
                         reserved_tokens=reserved, charged_tokens=reserved, settled=kind != "call",
                         violation=violation)
    db.add(row)
    db.flush()
    return row.id


def apply_new_account_limit(user, now, limits):
    from .ai_packages import utc
    cap = settings.ai_new_user_quota_tokens
    created = utc(user.created_at)
    if cap and created and now - timedelta(days=settings.ai_new_user_days) < created <= now:
        current = limits["daily_tokens"]
        limits["daily_tokens"] = min(current, cap) if current is not None else cap


def check_policy(db, user, feature, original, now, day, month, day_reset, month_reset, *, select_model=True):
    from .ai_packages import effective_policy, utc

    package, version, config, limits, _ = effective_policy(db, user.id, now)
    apply_new_account_limit(user, now, limits)
    fallback = config.on_quota_exhausted == "fallback"

    def reject(code, status, kind=None, limit=None, used=None, reset=None, *, can_fallback=fallback):
        raise AiPolicyError(code, status, package=package.code if package else "default",
                            version=version.number if version else None, kind=kind, limit=limit,
                            used=used, reset=reset, now=now, fallback=can_fallback)

    if user.ai_locked:
        reject("ai_access_locked", 403, can_fallback=True)
    if feature not in config.allowed_features:
        reject("ai_feature_unavailable", 403, can_fallback=True)
    call = original
    category = "complex" if input_upper(original) > 1000 or feature in {"grammar_practice", "listening", "internship"} else "simple"
    choice = config.models_by_task.get(feature, {}).get(category) or config.models_by_feature.get(feature)
    # Retrieval has its own fixed vector representation. Dictionary translations stay local.
    if select_model and choice and not original.embedding:
        if feature == "dictionary" and choice.provider != "ollama":
            reject("ai_model_unavailable", 503)
        call = replace(original, provider=choice.provider, model=choice.model)
    try:
        config.validate_models(only_feature=feature)
    except ValueError:
        reject("ai_model_unavailable", 503)
    # The existing context and per-request caps cover input + output together.
    input_cap = limits["max_input_tokens"]
    if input_cap is not None and input_upper(call) > input_cap:
        reject("ai_request_too_large", 422, "max_input_tokens", input_cap, input_upper(call))
    output_cap = limits["max_output_tokens"]
    if output_cap is not None and call.output > output_cap:
        call = replace(call, output=output_cap)
    sizes = [(kind, limits[kind]) for kind in ("max_tokens_per_request", "max_context_length") if limits[kind] is not None]
    if sizes:
        kind, limit = min(sizes, key=lambda item: item[1])
        bounded = fit(call, limit, config.on_request_too_large == "truncate")
        if bounded is None:
            reject("ai_request_too_large", 422, kind, limit, call.upper_bound)
        call = bounded
        if limits["max_context_length"] is not None and call.provider == "ollama":
            call = replace(call, context=min(call.context or limits["max_context_length"], limits["max_context_length"]))
    rpm = limits["requests_per_minute"]
    if rpm is not None:
        count, first = recent_calls(db, user.id, "call", now)
        if count >= rpm:
            reject("ai_request_rate_exceeded", 429, "requests_per_minute", rpm, count,
                   utc(first) + timedelta(minutes=1))
    if limits["daily_tokens"] is not None or limits["monthly_tokens"] is not None:
        daily, monthly = token_totals(db, user.id, day, month)
        for kind, used, reset in (("daily_tokens", daily, day_reset), ("monthly_tokens", monthly, month_reset)):
            limit = limits[kind]
            if limit is not None and used + call.upper_bound > limit:
                reject("ai_token_quota_exhausted", 429, kind, limit, used, reset)
    return call


def admit(factory, actor, feature, original, *, select_model=True):
    from .ai_operations import quota_mode
    with factory() as db:
        user = account_lock(db, actor.user_id)
        mode = quota_mode(db)
        from .ai_packages import utc
        if user is None or (actor.created_at and utc(user.created_at) != utc(actor.created_at)):
            raise AiPolicyError("ai_access_locked", 403, fallback=True)
        now = now_utc()
        day, month, day_reset, month_reset = calendar(now)
        violation = None
        planned = original
        if mode != "off":
            try:
                planned = check_policy(db, user, feature, original, now, day, month, day_reset, month_reset,
                                       select_model=select_model)
            except AiPolicyError as error:
                violation = error.detail["code"]
                if mode == "enforce":
                    add_entry(db, user.id, day, now, feature, "denied", violation=violation)
                    db.commit()
                    raise
        call = replace(planned, enforce_output=True) if mode == "enforce" else original
        user_id = user.id
        entry_id = add_entry(db, user_id, day, now, feature, "call", call.upper_bound, violation)
        db.commit()
        return Admission(call, entry_id, user_id)


def settle(factory, admission, result, *, succeeded):
    if admission.entry_id is None:
        return
    from .ai_gateway import _valid_tokens
    outer = admission.call
    if succeeded or _valid_tokens(result.input_tokens) or _valid_tokens(result.output_tokens):
        input_count = result.input_tokens if _valid_tokens(result.input_tokens) else input_upper(outer)
        output_count = result.output_tokens if _valid_tokens(result.output_tokens) else outer.output
        charged = input_count + output_count
    else:
        # A timeout or transport error might still have consumed provider tokens.
        charged = outer.upper_bound
    with factory.begin() as db:
        if account_lock(db, admission.user_id) is None:
            return
        db.execute(update(m.AiQuotaEntry).where(m.AiQuotaEntry.id == admission.entry_id,
                                                m.AiQuotaEntry.settled.is_(False))
                   .values(charged_tokens=charged, settled=True))


def consume_dictionary(db, user_id):
    account_lock(db, user_id)
    now = now_utc()
    count, _ = recent_calls(db, user_id, "dictionary", now)
    if count >= settings.dictionary_translation_per_minute:
        db.rollback()
        raise HTTPException(429, "dictionary_translation_rate_limited", headers={"Retry-After": "60"})
    day = now.astimezone(ZoneInfo(settings.app_timezone)).date()
    add_entry(db, user_id, day, now, "dictionary", "dictionary")
    db.commit()
