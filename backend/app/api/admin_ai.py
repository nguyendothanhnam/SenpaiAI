"""Read-only AI administration. Model requests never depend on these limits."""

import csv
from datetime import date, datetime, timedelta, timezone
from io import StringIO
from time import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session
from pydantic import Field, StrictBool

from ..core.auth import AI_ADMIN_EMAIL, is_ai_admin_email, require_admin
from ..core.database import get_db
from ..models.database import AdminReadWindow, AiPackageLimitOverride, AiUsageDaily, AiUsageEvent, User
from ..core.config import settings
from ..models.ai_package import Confirmed, FEATURES, Feature, available_models
from ..services.ai_operations import budget_status, controls, lock_controls, quota_mode
from ..services import accounts
from ..services import admin_audit as history
from ..services.admin_access import audit, lock_access_changes
from ..services import ai_packages as plans
from ..services.ai_usage import DETAIL_DAYS, TOTALS, dialect_insert, local_day

READS_PER_MINUTE = 60


def limit_admin_reads(user=Depends(require_admin), db: Session = Depends(get_db)):
    minute = int(time()) // 60
    row = AdminReadWindow
    insert = dialect_insert(db, row).values(admin_id=user.id, minute=minute, requests=1)
    result = db.scalar(insert.on_conflict_do_update(
        index_elements=["admin_id"],
        set_={"minute": minute, "requests": case((row.minute == minute, row.requests + 1), else_=1)},
        where=or_(row.minute < minute, (row.minute == minute) & (row.requests < READS_PER_MINUTE)),
    ).returning(row.requests))
    db.commit()
    if result is None:
        raise HTTPException(429, "admin_read_rate_limited", headers={"Retry-After": str(60 - int(time()) % 60)})


def prevent_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/admin/ai", tags=["admin-ai"], include_in_schema=False,
                   dependencies=[Depends(limit_admin_reads), Depends(prevent_cache)])


class UsageFilter:
    def __init__(self, start: date | None = None, end: date | None = None,
                 feature: str | None = Query(None, max_length=64), provider: str | None = Query(None, max_length=24),
                 model: str | None = Query(None, max_length=128)):
        today = local_day()
        self.end = end or today
        self.start = start or self.end - timedelta(days=29)
        if self.start > self.end or (self.end - self.start).days >= 366 or self.end > today:
            raise HTTPException(422, "invalid_usage_range")
        self.dimensions = {key: value for key, value in (("feature", feature), ("provider", provider), ("model", model))
                           if value is not None}

    def where(self, table):
        return (table.day.between(self.start, self.end),
                *(getattr(table, key) == value for key, value in self.dimensions.items()))


def sums(table=AiUsageDaily):
    return [func.coalesce(func.sum(getattr(table, field)), 0).label(field) for field in TOTALS]


def output(row):
    data = {key: int(value) if key in TOTALS else value for key, value in row.items()}
    if "input_tokens" in data and "output_tokens" in data:
        data["total_tokens"] = data["input_tokens"] + data["output_tokens"]
        if "cache_hits" in data:
            data["cache_hit_rate"] = data["cache_hits"] / data["calls"] if data["calls"] else None
    return data


def median_latency(db, filters):
    event = AiUsageEvent
    ranks = select(event.duration_ms.label("ms"), func.row_number().over(order_by=event.duration_ms).label("rank"),
                   func.count().over().label("size")).where(*filters.where(event)).subquery()
    return db.scalar(select(func.avg(ranks.c.ms)).where(2 * ranks.c.rank >= ranks.c.size,
                                                       2 * ranks.c.rank <= ranks.c.size + 2))


@router.get("/overview")
def overview(filters: UsageFilter = Depends(), limit: int = Query(20, ge=1, le=100),
             offset: int = Query(0, ge=0, le=10000), db: Session = Depends(get_db)):
    daily = AiUsageDaily
    criteria = filters.where(daily)
    total = output(db.execute(select(*sums()).where(*criteria)).mappings().one())
    today = local_day()
    tokens = daily.input_tokens + daily.output_tokens
    today_tokens, month_tokens = db.execute(select(
        func.coalesce(func.sum(case((daily.day == today, tokens), else_=0)), 0),
        func.coalesce(func.sum(tokens), 0),
    ).where(daily.day.between(today.replace(day=1), today))).one()

    def groups(*dimensions, paginate=True, extra=(), by_tokens=False):
        stmt = select(*dimensions, *sums()).where(*criteria, *extra).group_by(*dimensions)
        ranking = func.sum(daily.input_tokens + daily.output_tokens) if by_tokens else func.sum(daily.calls)
        stmt = (stmt.order_by(ranking.desc(), *dimensions).offset(offset).limit(limit + 1)
                if paginate else stmt.order_by(*dimensions))
        rows = [output(row) for row in db.execute(stmt).mappings()]
        return {"items": rows[:limit], "has_more": len(rows) > limit} if paginate else rows

    return {
        "start": filters.start, "end": filters.end, "totals": total,
        "error_rate": total["failures"] / total["calls"] if total["calls"] else None,
        "median_latency_ms": median_latency(db, filters),
        "detail_retained_from": local_day() - timedelta(days=DETAIL_DAYS),
        "by_day": groups(daily.day, paginate=False), "by_feature": groups(daily.feature),
        "by_model": groups(daily.provider, daily.model),
        "top_users": groups(daily.user_id, extra=(daily.user_id.in_(
            select(User.id).where(func.lower(User.email) != AI_ADMIN_EMAIL)
        ),), by_tokens=True),
        "cost_currency": "USD", "today_tokens": today_tokens, "month_tokens": month_tokens, "today": today,
    }


class EmergencyUpdate(Confirmed):
    disabled: StrictBool
    disabled_features: set[Feature] = Field(default_factory=set)


@router.get("/operations")
def operations(db: Session = Depends(get_db)):
    event = AiUsageEvent
    hourly = func.sum(event.input_tokens + event.output_tokens)
    cutoff = datetime.now(timezone.utc) - timedelta(hours=1)
    spikes = db.execute(select(event.user_id, hourly.label("tokens")).where(
        event.user_id.is_not(None), event.started_at >= cutoff).group_by(event.user_id)
        .having(hourly >= settings.ai_abuse_tokens_per_hour).order_by(hourly.desc()).limit(100)).mappings()
    return {"controls": controls(db), "budget": budget_status(db, local_day()),
            "alerts": [{"code": "ai_usage_spike", **row} for row in spikes], "cost_currency": "USD",
            "quota_mode": quota_mode(db), "timezone": settings.app_timezone, "today": local_day(),
            "default_package": plans.default_code(db), "features": FEATURES, "models": available_models()}


class QuotaModeChange(Confirmed):
    mode: Literal["off", "observe", "enforce"]


@router.put("/operations/quota-mode")
def set_quota_mode(body: QuotaModeChange, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    lock_access_changes(db)
    if db.scalar(select(User.id).where(User.id == user.id, User.role == "admin", User.is_active.is_(True))) is None:
        raise HTTPException(403, "forbidden")
    state = lock_controls(db)
    before = quota_mode(db)
    if before != body.mode:
        state.quota_mode = body.mode
        audit(db, actor_id=user.id, target_id=None, source="api", action="ai_quota_mode_changed",
              before={"mode": before}, after={"mode": body.mode})
    db.commit()
    return {"mode": body.mode}


def audit_filters(target_id: int | None = Query(None, ge=1), actor_id: int | None = Query(None, ge=1),
                  action: str | None = Query(None, max_length=32), actor: str = Query("", max_length=150),
                  kind: str = Query("", max_length=20), reason: str = Query("", max_length=500),
                  start: date | None = None, end: date | None = None):
    return dict(target_id=target_id, actor_id=actor_id, action=action, actor=actor, kind=kind,
                reason=reason, start=start, end=end)


@router.get("/audit")
def audit_history(filters=Depends(audit_filters), limit: int = Query(30, ge=1, le=100),
                  offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    statement, actions = history.history_query(db, **filters)
    rows = db.scalars(statement.offset(offset).limit(limit + 1)).all()
    return {"items": list(history.present(db, rows[:limit])), "has_more": len(rows) > limit,
            "actions": actions, "groups": {action: history.category(action) for action in actions}}


class AuditExport(Confirmed):
    # The web client supplies its shared, translated CSV headings and action labels.
    labels: dict[str, str] = Field(default_factory=dict, max_length=128)
    reason: str = Field(min_length=1, max_length=500)


@router.post("/audit/export")
def export_audit(body: AuditExport, filters=Depends(audit_filters), db: Session = Depends(get_db),
                 user: User = Depends(require_admin)):
    if not body.reason.strip():
        raise HTTPException(422, "reason_required")
    statement, _ = history.history_query(db, **filters)
    # Materialise the masked export in one snapshot before recording the export itself.
    rows = db.scalars(statement).yield_per(250)
    output = StringIO()
    writer = csv.writer(output)

    def caption(key):
        return history.csv_cell(body.labels.get(key, key))[:150]

    writer.writerow([caption(key) for key in ("UTC", "Action", "Type", "Actor", "Target", "Reason")])
    rows_count = 0
    for row in rows:
        rows_count += 1
        data = history.clean(row.after) or {}
        writer.writerow([plans.stamp(row.created_at), caption(row.action), caption(history.category(row.action)),
                         history.mask_number(row.actor_id), history.mask_number(row.target_id),
                         history.csv_cell(data.get("reason", ""))])
    audit(db, actor_id=user.id, target_id=None, source="api", action="audit_exported",
          before=None, after={"reason": body.reason.strip(), "count": rows_count})
    db.commit()
    return Response(content=output.getvalue(), media_type="text/csv", headers={"Cache-Control": "no-store"})


@router.put("/operations/emergency")
def emergency(body: EmergencyUpdate, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    lock_access_changes(db)
    if db.scalar(select(User.id).where(User.id == user.id, User.role == "admin", User.is_active.is_(True))) is None:
        raise HTTPException(403, "forbidden")
    state = lock_controls(db)
    before = {"disabled": state.disabled, "disabled_features": state.disabled_features}
    after = {"disabled": body.disabled, "disabled_features": sorted(body.disabled_features)}
    if before != after:
        state.disabled, state.disabled_features = after["disabled"], after["disabled_features"]
        audit(db, actor_id=user.id, target_id=None, source="api", action="ai_emergency_changed",
              before=before, after=after)
    db.commit()
    return after


def masked_email(email):
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain[:1]}***"


def account_policy(db, account):
    if account.deleted_at:
        return {**accounts.summary(account), "package": {"code": "", "name": ""}, "version": None,
                "monthly_limit": None, "quota_month_tokens": 0}
    info = plans.usage_view(db, account)
    return {**accounts.summary(account), "package": info["package"], "version": info["version"], "monthly_limit": info["limits"]["monthly_tokens"],
            "quota_month_tokens": info["quota_usage"]["month_tokens"]}


@router.get("/users")
def users(status: str | None = Query(None, pattern="^(active|locked|deleted)$"),
          q: str = Query("", max_length=120), role: str | None = Query(None, pattern="^(user|admin)$"),
          active: bool | None = None, ai_locked: bool | None = None,
          limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0, le=10000),
          db: Session = Depends(get_db)):
    today = local_day()
    daily = AiUsageDaily
    monthly = select(daily.user_id, *sums()).where(
        daily.day.between(today.replace(day=1), today), daily.user_id.is_not(None)).group_by(daily.user_id).subquery()
    where = [func.lower(User.email) != AI_ADMIN_EMAIL]
    available = or_(User.is_active.is_(True),
                    (User.locked_at.is_not(None) & User.locked_until.is_not(None) & (User.locked_until <= accounts.now())))
    if status == "deleted":
        where.append(User.deleted_at.is_not(None))
    elif status:
        where.extend([User.deleted_at.is_(None), available if status == "active" else ~available])
    if q.strip():
        value = q.strip().lower()
        where.append(or_(func.lower(User.email).contains(value, autoescape=True),
                         func.lower(User.username).contains(value, autoescape=True)))
    for field, value in ((User.role, role), (available, active), (User.ai_locked, ai_locked)):
        if value is not None:
            where.append(field == value)
    stmt = select(User.id, User.username, User.email, User.role, User.is_active, User.ai_locked,
                  *(func.coalesce(getattr(monthly.c, key), 0).label(key) for key in TOTALS)) \
        .outerjoin(monthly, monthly.c.user_id == User.id).where(*where).order_by(User.id).offset(offset).limit(limit + 1)
    rows = [output(row) for row in db.execute(stmt).mappings()]
    for row in rows[:limit]:
        row["email"] = masked_email(row["email"])
        if db.get(User, row["id"]).deleted_at:
            row["email"] = row["username"] = ""
        row.update(account_policy(db, db.get(User, row["id"])))
    return {"items": rows[:limit], "has_more": len(rows) > limit, "month_start": today.replace(day=1)}


@router.get("/users/{user_id}/usage")
def user_usage(user_id: int = Path(ge=1, le=2_147_483_647), filters: UsageFilter = Depends(),
               limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0, le=10000),
               db: Session = Depends(get_db)):
    account = db.get(User, user_id)
    if account is None or is_ai_admin_email(account.email):
        raise HTTPException(404, "account_not_found")
    event, daily = AiUsageEvent, AiUsageDaily
    fields = ("id", "day", "started_at", "feature", "provider", "model", "input_tokens", "output_tokens",
              "estimated", "duration_ms", "outcome", "error_type", "estimated_cost_microusd", "cache_hit")
    rows = db.execute(select(*(getattr(event, field) for field in fields)).where(
        event.user_id == user_id, *filters.where(event)).order_by(event.started_at.desc(), event.id)
        .offset(offset).limit(limit + 1)).mappings().all()
    totals = db.execute(select(*sums()).where(daily.user_id == user_id, *filters.where(daily))).mappings().one()
    items = [dict(row) for row in rows[:limit]]
    for item in items:
        started = item["started_at"]
        item["started_at"] = started.astimezone(timezone.utc) if started.tzinfo else started.replace(tzinfo=timezone.utc)
    def split(dimension):
        return [output(row) for row in db.execute(select(dimension, *sums()).where(
            daily.user_id == user_id, *filters.where(daily)).group_by(dimension).order_by(dimension)).mappings()]

    overrides = db.scalars(select(AiPackageLimitOverride).where(AiPackageLimitOverride.user_id == user_id)
                           .order_by(AiPackageLimitOverride.kind)).all()
    return {"user_id": user_id, "items": items, "start": filters.start, "end": filters.end,
            "has_more": len(rows) > limit, "totals": output(totals), "by_day": split(daily.day), "by_feature": split(daily.feature),
            "account": {"id": user_id, "username": "" if account.deleted_at else account.username,
                        "email": "" if account.deleted_at else masked_email(account.email),
                        "is_active": account.is_active, "role": account.role, "ai_locked": account.ai_locked,
                        **account_policy(db, account)},
            "overrides": [plans.override_view(row) for row in overrides]}


def csv_cell(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


@router.get("/usage.csv")
def usage_csv(filters: UsageFilter = Depends(), db: Session = Depends(get_db)):
    daily = AiUsageDaily
    fields = ("day", "user_id", "feature", "provider", "model", *TOTALS)
    query = select(*(getattr(daily, field) for field in fields)).where(*filters.where(daily)).order_by(
        daily.day, daily.owner_key, daily.feature, daily.provider, daily.model)
    bind = db.get_bind()
    db.rollback()

    def rows():
        buffer = StringIO()
        writer = csv.writer(buffer)
        writer.writerow((*fields, "actor"))
        yield buffer.getvalue()
        with Session(bind) as reader:
            for row in reader.execute(query.execution_options(yield_per=250)):
                buffer.seek(0)
                buffer.truncate()
                writer.writerow((*map(csv_cell, row), "system" if row.user_id is None else "user"))
                yield buffer.getvalue()

    return StreamingResponse(rows(), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=ai-usage.csv", "Cache-Control": "no-store"})
