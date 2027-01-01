"""Resolve and administer AI policy. This module does not enforce the policy."""

import asyncio
import logging
from collections import Counter
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select

from ..core.config import settings
from ..core.auth import AI_ADMIN_EMAIL, is_ai_admin_email
from ..models import database as m
from ..models.ai_package import Configuration, LIMIT_KINDS
from . import plan_pricing as pricing
from .admin_access import access_state, audit, guard_last_admin, lock_access_changes, set_user_ai_lock

logger = logging.getLogger(__name__)
QUOTA_WARNING_PERCENT = 80


def utc_now():
    return datetime.now(timezone.utc)


def utc(value):
    if value is None:
        return None
    return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


def stamp(value):
    value = utc(value)
    return value.isoformat() if value else None


def package_view(row):
    return {key: getattr(row, key) for key in ("code", "name", "description", "enabled")}


OFFER_FIELDS = ("price_vnd", "term_count", "term_unit", "display_name", "benefits", "tier")


def version_view(row):
    return {
        "trial_price": pricing.trial(row),
        "offer": {key: getattr(row, key) for key in OFFER_FIELDS} if row.for_sale else None,
        "package_code": row.package_code, "number": row.number, "state": row.state,
        "configuration": row.published_policy, "notes": row.notes,
        "created_by": row.created_by, "created_at": stamp(row.created_at),
        "effective_at": stamp(row.effective_at), "activated_at": stamp(row.activated_at),
        "withdrawn_at": stamp(row.withdrawn_at),
    }


def assignment_view(row):
    return {"id": row.id, "user_id": row.user_id, "package_code": row.package_code, "source": row.source,
            "pinned_version": row.pinned_version, "starts_at": stamp(row.starts_at), "ends_at": stamp(row.ends_at),
            "assigned_by": row.assigned_by, "reason": row.reason}


def override_view(row):
    return {"user_id": row.user_id, "kind": row.kind, "value": row.value,
            "expires_at": stamp(row.expires_at), "reason": row.reason,
            "created_by": row.created_by, "created_at": stamp(row.created_at)}


def assignment_query(now):
    row = m.AiPackageAssignment
    return select(row).where(row.starts_at <= now, or_(row.ends_at.is_(None), row.ends_at > now)) \
        .order_by(row.starts_at.desc(), row.id.desc())


def valid_scheduled_version(row):
    try:
        Configuration.model_validate(row.published_policy).validate_models()
    except ValueError:
        return False
    return True


class EffectiveVersions:
    def __init__(self, db, now, codes=None):
        row, package = m.AiPackageVersion, m.AiPackage
        stmt = select(row, package).join(package, package.code == row.package_code).where(
            or_(row.activated_at.is_not(None), (row.state == "draft") & (row.effective_at <= now)),
        ).order_by(row.effective_at.desc(), row.number.desc())
        if codes is not None:
            stmt = stmt.where(row.package_code.in_(codes))
        self.latest = {}
        self.pinned = {}
        self.purchased = {}
        for version, item in db.execute(stmt):
            if version.activated_at and version.for_sale:
                self.purchased[(item.code, version.number)] = (item, version)
            if not item.enabled or version.withdrawn_at:
                continue
            if version.state == "draft" and (not valid_scheduled_version(version) or pricing.trial(current_row(db, item.code))):
                continue
            pair = item, version
            self.pinned[(item.code, version.number)] = pair
            if version.state in {"active", "draft"}:
                self.latest.setdefault(item.code, pair)

    def pick(self, assignment):
        if assignment.source in {"paid", "free"}:
            return self.purchased.get((assignment.package_code, assignment.pinned_version))
        if assignment.pinned_version is not None:
            return self.pinned.get((assignment.package_code, assignment.pinned_version))
        return self.latest.get(assignment.package_code)


def default_code(db):
    row = db.get(m.AiPackageDefault, 1)
    return row.package_code if row is not None else "default"


def effective_policy(db, user_id, now=None):
    now = now or utc_now()
    code = default_code(db)
    assignments = db.scalars(assignment_query(now).where(m.AiPackageAssignment.user_id == user_id)).all()
    catalog = EffectiveVersions(db, now, {code, *(row.package_code for row in assignments)})
    chosen_assignment = None
    pair = None
    for assignment in assignments:
        pair = catalog.pick(assignment)
        if pair:
            chosen_assignment = assignment.id
            break
    if pair is None:
        pair = catalog.latest.get(code)
    package, version = pair if pair else (None, None)
    policy = version.published_policy if version else {}
    if version and (version.package_code, version.number) == ("default", 1) and version.initial_defaults:
        legacy = db.get(m.AiFreePolicySnapshot, user_id)
        if legacy:
            policy = {**policy, **legacy.previous}
    config = Configuration.model_validate(policy)
    overrides = db.scalars(select(m.AiPackageLimitOverride).where(
        m.AiPackageLimitOverride.user_id == user_id,
        or_(m.AiPackageLimitOverride.expires_at.is_(None), m.AiPackageLimitOverride.expires_at > now),
    )).all()
    limits = {key: getattr(config, key) for key in LIMIT_KINDS}
    limits.update({row.kind: row.value for row in overrides})
    return package, version, config, limits, chosen_assignment


def effective_counts(db, now=None):
    now = now or utc_now()
    catalog = EffectiveVersions(db, now)
    counts = Counter()
    assigned = set()
    learner = (m.User.is_active.is_(True), func.lower(m.User.email) != AI_ADMIN_EMAIL)
    for row in db.scalars(assignment_query(now).join(m.User, m.User.id == m.AiPackageAssignment.user_id)
                          .where(*learner)):
        if row.user_id not in assigned and (pair := catalog.pick(row)):
            package, version = pair
            counts[(package.code, version.number)] += 1
            assigned.add(row.user_id)
    if pair := catalog.latest.get(default_code(db)):
        package, version = pair
        remaining = db.scalar(select(func.count(m.User.id)).where(*learner)) - len(assigned)
        if remaining:
            counts[(package.code, version.number)] += remaining
    return counts


def activation_impact(db, code, number, when=None):
    now = utc_now()
    when = max(now, utc(when) or now)
    package, version = get_package(db, code), get_version(db, code, number)
    catalog = EffectiveVersions(db, when)
    revised = EffectiveVersions(db, when)
    if package.enabled:
        revised.latest[code] = revised.pinned[(code, number)] = (package, version)
    default = default_code(db)
    learner = (m.User.is_active.is_(True), func.lower(m.User.email) != AI_ADMIN_EMAIL)
    rows = db.scalars(assignment_query(when).join(m.User, m.User.id == m.AiPackageAssignment.user_id)
                      .where(*learner)).all()
    users = db.scalars(select(m.User.id).where(*learner)).all()

    def resolve(versions):
        effective = {}
        for assignment in rows:
            if assignment.user_id not in effective and (pair := versions.pick(assignment)):
                effective[assignment.user_id] = (pair[0].code, pair[1].number)
        default_pair = versions.latest.get(default)
        default_key = (default_pair[0].code, default_pair[1].number) if default_pair else None
        return [effective.get(user_id, default_key) for user_id in users]

    affected = sum(before != after for before, after in zip(resolve(catalog), resolve(revised)))
    return {"users_affected": affected, "at": stamp(when)}


def usage_view(db, user, now=None):
    from .ai_quota import apply_new_account_limit, token_totals
    from .ai_operations import quota_mode
    mode = quota_mode(db)
    now = now or utc_now()
    package, version, config, limits, assigned = effective_policy(db, user.id, now)
    if mode != "off":
        apply_new_account_limit(user, now, limits)
    zone = ZoneInfo(settings.app_timezone)
    today = now.astimezone(zone).date()
    month = today.replace(day=1)
    next_month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    daily = m.AiUsageDaily
    tokens = daily.input_tokens + daily.output_tokens
    used_today, used_month = db.execute(select(
        func.coalesce(func.sum(case((daily.day == today, tokens), else_=0)), 0),
        func.coalesce(func.sum(tokens), 0),
    ).where(daily.user_id == user.id, daily.day.between(month, today))).one()
    quota_today, quota_month = token_totals(db, user.id, today, month)
    resets = {"day": datetime.combine(today + timedelta(days=1), time.min, zone),
              "month": datetime.combine(next_month, time.min, zone)}
    alerts = []
    if mode == "enforce" and not user.ai_locked:
        for period, used, limit in (("day", quota_today, limits["daily_tokens"]),
                                     ("month", quota_month, limits["monthly_tokens"])):
            if limit is not None and used * 100 >= limit * QUOTA_WARNING_PERCENT:
                alerts.append({"period": period, "level": "exhausted" if used >= limit else "near",
                               "reset_at": resets[period]})
    return {
        "package": {key: getattr(package, key) for key in ("code", "name", "description")}
        if package else {"code": "default", "name": "Default", "description": ""},
        "version": version.number if version else None, "assigned": assigned is not None,
        "published_limits": {key: version.published_policy.get(key) for key in LIMIT_KINDS} if version else {},
        "legacy_policy": bool(version and version.initial_defaults and db.get(m.AiFreePolicySnapshot, user.id)),
        "limits": limits, "allowed_features": config.allowed_features,
        "usage": {"today_tokens": int(used_today), "month_tokens": int(used_month)},
        "quota_usage": {"today_tokens": quota_today, "month_tokens": quota_month},
        "quota_alerts": alerts, "quota_warning_percent": QUOTA_WARNING_PERCENT,
        "reset_at": resets,
        "timezone": settings.app_timezone, "ai_locked": user.ai_locked,
        "external_ai_features": sorted(set(config.allowed_features) & set(settings.ai_external_features)),
        "enforcement_enabled": mode == "enforce", "enforcement_mode": mode,
    }


def compare_versions(first, second):
    differences = []

    def compare(left, right, path):
        if left == right:
            return
        if isinstance(left, dict) and isinstance(right, dict):
            for key in sorted(left.keys() | right.keys()):
                compare(left.get(key), right.get(key), f"{path}.{key}" if path else key)
        else:
            differences.append({"field": path, "before": left, "after": right})

    compare(first.published_policy, second.published_policy, "configuration")
    compare(first.notes, second.notes, "notes")
    compare(version_view(first)["offer"], version_view(second)["offer"], "offer")
    return differences


def _record(db, actor, action, before, after, *, target=None, reason=None):
    # Resolve account names at read time and keep identity fields out of JSON.
    exclude = {"user_id", "assigned_by", "created_by"}
    before = {key: value for key, value in before.items() if key not in exclude} if before else None
    after = {key: value for key, value in after.items() if key not in exclude} if after else None
    if reason is not None:
        from .momo_gateway import contains_credentials
        after = {**(after or {}), "reason": "[redacted]" if contains_credentials(reason) else reason}
    audit(db, actor_id=actor, target_id=target, source="api" if actor is not None else "scheduler",
          action=action, before=before, after=after)


def record_initial_policy(db, before, after, reason):
    audit(db, source="cli", target_id=None, action="ai_version_seeded",
          before=before, after={**after, "reason": reason})


def get_package(db, code):
    row = db.get(m.AiPackage, code)
    if row is None:
        raise HTTPException(404, "ai_package_not_found")
    return row


def get_version(db, code, number):
    row = db.get(m.AiPackageVersion, (code, number))
    if row is None:
        raise HTTPException(404, "ai_package_version_not_found")
    return row


def current_row(db, code):
    return db.scalar(select(m.AiPackageVersion).where(
        m.AiPackageVersion.package_code == code, m.AiPackageVersion.state == "active"))


def activate_now(db, row, when, actor):
    before = version_view(row)
    old = current_row(db, row.package_code)
    pricing.check_transition(db, old)
    if old is not None:
        prior = version_view(old)
        old.state = "retired"
        db.flush()
        _record(db, actor, "ai_version_superseded", prior, version_view(old))
    row.state = "active"
    row.effective_at = when
    row.activated_at = row.activated_at or when
    row.withdrawn_at = None
    db.flush()
    _record(db, actor, "ai_version_activated", before, version_view(row))


def due_query(now):
    row = m.AiPackageVersion
    return select(row).where(row.state == "draft", row.effective_at <= now).order_by(row.effective_at, row.number)


def apply_due(db, now):
    for row in db.scalars(due_query(now)).all():
        if pricing.trial(current_row(db, row.package_code)):
            continue
        if valid_scheduled_version(row):
            activate_now(db, row, utc(row.effective_at), None)
        else:
            before = version_view(row)
            row.state, row.withdrawn_at = "retired", now
            db.flush()
            _record(db, None, "ai_schedule_rejected", before, version_view(row), reason="invalid_ai_model_configuration")


def run_due(session_factory):
    with session_factory() as db:
        now = utc_now()
        if db.scalar(due_query(now).limit(1)) is None:
            return
        lock_access_changes(db)
        apply_due(db, utc_now())
        db.commit()


async def schedule_loop(session_factory):
    while True:
        try:
            await asyncio.to_thread(run_due, session_factory)
        except Exception:
            logger.warning("ai_package_schedule_failed")
        await asyncio.sleep(20)


class PackageAdmin:
    """Mutations run in the caller's transaction under the account/configuration lock."""

    def __init__(self, db, actor, now=None):
        self.db, self.actor, self.now = db, actor, now or utc_now()

    def log(self, action, before, after, *, target=None, reason=None):
        _record(self.db, self.actor, action, before, after, target=target, reason=reason)

    def create(self, body):
        if self.db.get(m.AiPackage, body.code):
            raise HTTPException(409, "ai_package_code_exists")
        row = m.AiPackage(**body.model_dump(), enabled=True)
        self.db.add(row)
        self.log("ai_package_created", None, package_view(row))
        return package_view(row)

    def change(self, code, body):
        row = get_package(self.db, code)
        if body.enabled is not None and body.enabled != row.enabled and not body.reason and self.db.scalar(
                select(m.AiPackageVersion.number).where(m.AiPackageVersion.package_code == code,
                    m.AiPackageVersion.for_sale.is_(True)).limit(1)):
            raise HTTPException(422, "offer_reason_required")
        if body.enabled is False and code == default_code(self.db):
            raise HTTPException(409, "ai_default_package_required")
        before = package_view(row)
        for key in ("name", "description", "enabled"):
            value = getattr(body, key)
            if value is not None:
                setattr(row, key, value)
        after = package_view(row)
        if before != after:
            self.log("ai_package_changed", before, after, reason=body.reason)
        return after

    @staticmethod
    def checked(config):
        try:
            config.validate_models()
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return config.model_dump(mode="json")

    def new_draft(self, code, body):
        get_package(self.db, code)
        offer = body.offer
        if offer:
            existing = self.db.scalar(select(m.AiPackageVersion).where(m.AiPackageVersion.offer_key == offer.request_key))
            if existing:
                if existing.package_code != code or any(getattr(existing, k) != getattr(offer, k) for k in OFFER_FIELDS):
                    raise HTTPException(409, "offer_key_conflict")
                return version_view(existing)
        previous = get_version(self.db, code, body.copy_from) if body.copy_from is not None else None
        patch = body.configuration.model_dump(exclude_unset=True) if body.configuration is not None else {}
        config = self.checked(Configuration.model_validate({**(previous.published_policy if previous else {}), **patch}))
        number = self.db.scalar(select(func.max(m.AiPackageVersion.number)).where(m.AiPackageVersion.package_code == code))
        row = m.AiPackageVersion(
            package_code=code, number=(number or 0) + 1, state="draft", configuration=config,
            notes=body.notes if body.notes is not None else previous.notes if previous else "",
            created_at=self.now, created_by=self.actor,
        )
        if offer:
            for key in OFFER_FIELDS:
                setattr(row, key, getattr(offer, key))
            row.for_sale, row.offer_key = True, offer.request_key
        self.db.add(row)
        prior = previous or current_row(self.db, code)
        self.log("ai_draft_created", version_view(prior) if prior else None, version_view(row),
                 reason=offer.reason if offer else None)
        return version_view(row)

    def edit_draft(self, code, number, body):
        row = get_version(self.db, code, number)
        if row.state != "draft" or row.effective_at is not None:
            raise HTTPException(409, "ai_version_immutable")
        before = version_view(row)
        if body.configuration is not None:
            patch = body.configuration.model_dump(exclude_unset=True)
            row.configuration = self.checked(Configuration.model_validate({**row.configuration, **patch}))
        if body.notes is not None:
            row.notes = body.notes
        after = version_view(row)
        if before != after:
            self.log("ai_draft_changed", before, after)
        return after

    def activate(self, code, number, body):
        apply_due(self.db, self.now)
        row = get_version(self.db, code, number)
        when = utc(body.effective_at) or self.now
        if row.state == "active":
            if when > self.now:
                raise HTTPException(409, "ai_cannot_schedule_active_version")
            return version_view(row)
        current = current_row(self.db, code)
        if pricing.trial(current):
            raise HTTPException(409, "use_price_publication")
        if (row.for_sale and row.price_vnd and row.term_unit == "day" and row.term_count < 30
                and settings.payment_provider == "momo" and not pricing.trial(row)):
            raise HTTPException(422, "short_trial_only")
        if row.for_sale and row.price_vnd and settings.payment_provider == "momo":
            pricing.check_price(row.price_vnd)
        if row.price_vnd and code == default_code(self.db):
            raise HTTPException(409, "paid_default_forbidden")
        if row.for_sale or (current and current.for_sale):
            if not body.reason:
                raise HTTPException(422, "price_reason_required")
            self.log("ai_offer_activation", version_view(current) if current else None,
                     version_view(row), reason=body.reason)
        if row.state == "retired" and row.activated_at is None:
            raise HTTPException(409, "ai_version_never_activated")
        self.checked(Configuration.model_validate(row.configuration))
        if when > self.now:
            if row.state != "draft":
                raise HTTPException(409, "ai_schedule_requires_draft")
            before = version_view(row)
            row.effective_at = when
            if before != version_view(row):
                self.log("ai_version_scheduled", before, version_view(row))
        else:
            activate_now(self.db, row, self.now, self.actor)
        return version_view(row)

    def retire(self, code, number, reason=None):
        apply_due(self.db, self.now)
        row = get_version(self.db, code, number)
        if row.withdrawn_at is not None:
            return version_view(row)
        if row.state == "active" and pricing.trial(row):
            raise HTTPException(409, "use_price_publication")
        if row.for_sale and not reason:
            raise HTTPException(422, "offer_reason_required")
        if row.state == "active" and code == default_code(self.db):
            raise HTTPException(409, "ai_default_package_required")
        before = version_view(row)
        row.state, row.withdrawn_at = "retired", self.now
        self.log("ai_version_retired", before, version_view(row), reason=reason)
        return version_view(row)

    def set_default(self, code):
        apply_due(self.db, self.now)
        package = get_package(self.db, code)
        if self.db.scalar(select(m.AiPackageVersion.number).where(
                m.AiPackageVersion.package_code == code, m.AiPackageVersion.price_vnd > 0,
                or_(m.AiPackageVersion.state == "active", (m.AiPackageVersion.state == "draft")
                    & m.AiPackageVersion.effective_at.is_not(None)))):
            raise HTTPException(409, "paid_default_forbidden")
        if not package.enabled or current_row(self.db, code) is None:
            raise HTTPException(409, "ai_package_has_no_active_version")
        row = self.db.get(m.AiPackageDefault, 1)
        previous = row.package_code if row else None
        if row is None:
            self.db.add(m.AiPackageDefault(id=1, package_code=code))
        else:
            row.package_code = code
        if previous != code:
            self.log("ai_default_changed", {"package_code": previous}, {"package_code": code})
        return {"package_code": code}

    def assign(self, body):
        apply_due(self.db, self.now)
        start, end = utc(body.starts_at) or self.now, utc(body.ends_at)
        if end is not None and end <= max(start, self.now):
            raise HTTPException(422, "invalid_assignment_window")
        package = get_package(self.db, body.package_code)
        versions = EffectiveVersions(self.db, max(self.now, start), {package.code})
        pair = (versions.pinned.get((package.code, body.pinned_version)) if body.pinned_version is not None
                else versions.latest.get(package.code))
        if not pair:
            raise HTTPException(409, "ai_assignment_version_unavailable")
        ids = set(self.db.scalars(select(m.User.id).where(m.User.id.in_(body.user_ids), m.User.deleted_at.is_(None))).all())
        if len(ids) != len(body.user_ids):
            raise HTTPException(404, "account_not_found")
        rows = []
        for user_id in body.user_ids:
            previous = self.db.scalar(assignment_query(start).where(m.AiPackageAssignment.user_id == user_id).limit(1))
            if previous is not None and previous.source == "admin" and previous.package_code == package.code and previous.pinned_version == body.pinned_version \
                    and utc(previous.ends_at) == end and previous.reason == body.reason \
                    and (body.starts_at is None or utc(previous.starts_at) == start):
                rows.append(assignment_view(previous))
                continue
            row = m.AiPackageAssignment(user_id=user_id, package_code=package.code, pinned_version=body.pinned_version,
                                        starts_at=start, ends_at=end, assigned_by=self.actor, reason=body.reason)
            self.db.add(row)
            self.db.flush()
            self.db.add(m.AiSubscription(user_id=user_id, assignment_id=row.id, source="admin",
                                         package_code=package.code, version=body.pinned_version,
                                         starts_at=start, ends_at=end, state="scheduled" if start > self.now else "active"))
            after = assignment_view(row)
            self.log("ai_package_assigned", assignment_view(previous) if previous else None, after, target=user_id)
            rows.append(after)
        return rows

    def account(self, user_id):
        user = self.db.get(m.User, user_id)
        if user is None or user.deleted_at:
            raise HTTPException(404, "account_not_found")
        return user

    def override(self, user_id, kind, body):
        self.account(user_id)
        expiry = utc(body.expires_at)
        if expiry is not None and expiry <= self.now:
            raise HTTPException(422, "invalid_override_expiry")
        row = self.db.get(m.AiPackageLimitOverride, (user_id, kind))
        before = override_view(row) if row else None
        if row is None:
            row = m.AiPackageLimitOverride(user_id=user_id, kind=kind)
            self.db.add(row)
        elif row.value == body.value and utc(row.expires_at) == expiry and row.reason == body.reason:
            return before
        row.value, row.expires_at, row.reason = body.value, expiry, body.reason
        row.created_by, row.created_at = self.actor, self.now
        after = override_view(row)
        self.log("ai_override_set", before, after, target=user_id)
        return after

    def remove_override(self, user_id, kind, reason):
        self.account(user_id)
        row = self.db.get(m.AiPackageLimitOverride, (user_id, kind))
        if row is not None:
            self.log("ai_override_removed", override_view(row), None, target=user_id, reason=reason)
            self.db.delete(row)
        return {"removed": row is not None}

    def lock(self, user_id, body):
        user = self.account(user_id)
        set_user_ai_lock(self.db, user, actor_id=self.actor, locked=body.locked, reason=body.reason)
        return {"user_id": user.id, "ai_locked": user.ai_locked}

    def change_role(self, user_id, body):
        user = self.db.scalar(select(m.User).where(m.User.id == user_id).with_for_update())
        if user is None or user.deleted_at:
            raise HTTPException(404, "account_not_found")
        if body.role != user.role and user.id == self.actor and user.role == "admin":
            guard_last_admin(self.db, user, remains_available=False)
            raise HTTPException(409, "protected_account")
        if body.role == "admin" and not is_ai_admin_email(user.email):
            raise HTTPException(403, "admin_account_restricted")
        if body.role == "admin" and not user.is_active:
            raise HTTPException(409, "inactive_admin_account")
        before = access_state(user)
        if body.role != user.role:
            guard_last_admin(self.db, user, remains_available=body.role == "admin" and not user.ai_locked)
            user.role = body.role
            self.log("account_role_changed", before, access_state(user), target=user.id, reason=body.reason)
        return {"user_id": user.id, "role": user.role}
