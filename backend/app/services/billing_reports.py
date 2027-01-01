"""Read models for checkout, subscription periods, reconciliation and sandbox accounting."""

import csv
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from io import StringIO
from zoneinfo import ZoneInfo

from fastapi import HTTPException, Query
from sqlalchemy import and_, case, func, literal, or_, select, union_all

from ..core.config import settings
from ..models import database as m
from . import ai_billing as billing, sales_records as sales
from .payment_gateways import display, mode
from . import ai_packages as plans
from .ai_packages import stamp, utc
from .ai_usage import local_day

Order = m.AiOrder
Refund = m.AiRefund
Version = m.AiPackageVersion
Subscription = m.AiSubscription
ORDER_STATES = sorted(set(billing.TRANSITIONS).union(*billing.TRANSITIONS.values()))
PLAN_JOIN = and_(Version.package_code == Order.package_code, Version.number == Order.version)
SETTLED = "succeeded"


def offer(package, version, *, policy=None):
    # Explicit allowlist: never return configuration, notes, model names or admin metadata.
    config = policy if policy is not None else plans.Configuration.model_validate(version.published_policy)
    def feature_view(key):
        # Only public, translated categories cross this boundary.
        default = getattr(settings, settings.llm_provider + "_model", "")
        choices = config.models_by_task.get(key, {})
        choice = config.models_by_feature.get(key)

        def different(item):
            return item and (item.provider != settings.llm_provider or item.model != default)

        mode = "standard"
        if any(different(item) for item in choices.values()):
            mode = "adaptive"
        elif different(choice):
            mode = "specialized"
        result = {"code": key, "mode": mode}
        # Only a fixed public family label, never the configured identifier.
        if mode == "specialized":
            for prefix, label in (("qwen", "Qwen"), ("llama", "Llama"), ("gpt-", "GPT"),
                                  ("gemma", "Gemma"), ("whisper", "Whisper"), ("mistral", "Mistral")):
                if choice.model.lower().startswith(prefix):
                    result["family"] = label
                    break
        return result

    return {
        "requests_per_minute": config.requests_per_minute, "max_input_tokens": config.max_input_tokens,
        "max_output_tokens": config.max_output_tokens, "max_tokens_per_request": config.max_tokens_per_request,
        "max_context_length": config.max_context_length,
        "daily_tokens": config.daily_tokens, "monthly_tokens": config.monthly_tokens,
        "features": [feature_view(key) for key in config.allowed_features],
        "package_code": version.package_code, "version": version.number,
        "display_name": version.display_name or package.name, "benefits": version.benefits or package.description,
        "price_vnd": version.price_vnd, "currency": "VND", "term_count": version.term_count,
        "term_unit": version.term_unit, "tier": version.tier,
    }


def catalog(db, uid=None):
    now = billing.utc_now()
    latest = plans.EffectiveVersions(db, now).latest
    queued, pending = [], {}
    if uid is not None:
        sub = Subscription
        queued = db.scalars(select(sub).where(sub.user_id == uid, sub.source != "admin",
                            sub.state.in_(billing.RUNNING), sub.ends_at > now).order_by(sub.starts_at, sub.id)).all()
        pending = {r.package_code: r.code for r in db.scalars(select(Order).where(
            Order.user_id == uid, Order.state.in_(billing.OPEN), Order.expires_at > now))}
    from .payment_controls import eligible
    from .plan_pricing import trial
    permitted = eligible(db, uid)
    items = []
    for package, version in latest.values():
        if not version.for_sale:
            continue
        start, end, parent = billing.purchase_window(db, queued, version, now)
        action = "renew" if parent else "later" if start > now else "upgrade" if queued else "start"
        items.append({**offer(package, version), "trial_price": trial(version), "checkout_allowed": permitted, "preview": {
            "starts_at": stamp(start), "ends_at": stamp(end), "action": action,
            "pending_code": pending.get(package.code),
        }})
    items.sort(key=lambda item: (item["tier"], item["price_vnd"], item["package_code"]))
    # Old clients use items as a checkout allowlist. Never turn the fallback into a sale.
    free = latest.get(plans.default_code(db))
    comparison = []
    if free and not free[1].price_vnd and not free[1].for_sale:
        comparison.append({**offer(*free), "fallback": True, "term_count": None, "term_unit": None})
    popular = settings.payment_popular_package
    comparison.extend({**item, "popular": item["package_code"] == popular} for item in items)
    return {**display(db), "publication": sales.publication(), "currency": "VND", "items": items, "comparison": comparison, "as_of": stamp(now)}


def subscription_view(row, now):
    end, start, grace = utc(row.ends_at), utc(row.starts_at), utc(row.grace_until)
    state = row.state
    if state in billing.RUNNING:
        if start > now:
            state = "scheduled"
        elif not end or now < end:
            state = "active"
        elif grace and now < grace:
            state = "grace"
        else:
            state = "expired"
    return {"source": row.source, "state": state, "starts_at": stamp(start), "ends_at": stamp(end),
            "grace_until": stamp(grace), "package_code": row.package_code, "version": row.version,
            "order_code": row.order_code}


def membership(db, uid):
    now = billing.utc_now()
    package, version, policy, limits, assignment = plans.effective_policy(db, uid, now)
    row = db.scalar(select(Subscription).where(Subscription.user_id == uid,
                    Subscription.assignment_id == assignment)) if assignment is not None else None
    current = subscription_view(row, now) if row else {
        "source": "admin" if assignment is not None else "default", "state": "active",
        "starts_at": None, "ends_at": None, "grace_until": None, "order_code": None,
    }
    if package and version:
        current.update(offer(package, version, policy=policy))
        current.update(daily_tokens=limits["daily_tokens"], monthly_tokens=limits["monthly_tokens"])
        if not version.for_sale:
            current.update(term_count=None, term_unit=None)
    else:
        current.update(package_code=plans.default_code(db), version=None)
    upcoming = db.scalars(select(Subscription).where(
        Subscription.user_id == uid, Subscription.starts_at > now, Subscription.state.in_(billing.RUNNING),
    ).order_by(Subscription.starts_at, Subscription.id).limit(11)).all()
    last = db.scalar(select(Subscription).where(
        Subscription.user_id == uid, Subscription.order_code.is_not(None),
        Subscription.state != "revoked", Subscription.ends_at <= now,
        Subscription.ends_at > now - timedelta(days=30),
        or_(Subscription.grace_until.is_(None), Subscription.grace_until <= now),
    ).order_by(Subscription.ends_at.desc(), Subscription.id.desc()).limit(1))
    current["expires_to_default"] = bool(row and row.ends_at and not upcoming)
    return {**display(db), "return_to_free": billing.free_return(db, uid, now), "current": current, "upcoming": [subscription_view(r, now) for r in upcoming[:10]],
            "has_more": len(upcoming) > 10, "auto_renew": False, "as_of": stamp(now),
            "last_expired": subscription_view(last, now) if last and current["source"] == "default" else None}


def state_at(order, now):
    if order.state in billing.OPEN and utc(order.expires_at) <= now:
        return "expired"
    return order.state


def summaries(db, rows, *, admin=False, now=None):
    if not rows:
        return []
    now = now or billing.utc_now()
    codes = [r.code for r in rows]
    refunds = {code: (int(amount), bool(missing)) for code, amount, missing in db.execute(
        select(Refund.order_code, func.sum(Refund.amount), func.count()-func.count(Refund.settled_at))
        .where(Refund.order_code.in_(codes), Refund.state == SETTLED).group_by(Refund.order_code))}
    names = dict(db.execute(select(Order.code, Version.display_name).join(Version, PLAN_JOIN)
                            .where(Order.code.in_(codes))).all())
    items = []
    for row in rows:
        refunded, missing = refunds.get(row.code, (0, False))
        review = row.review or ("refund_date_missing" if missing else None)
        item = {"code": row.code, "package_code": row.package_code, "display_name": names.get(row.code),
                "version": row.version, "state": state_at(row, now), "amount": row.amount,
                "currency": row.currency, "sandbox": row.sandbox, "provider": row.provider, "created_at": stamp(row.created_at),
                "expires_at": stamp(row.expires_at), "paid_at": stamp(row.paid_at),
                "refunded": refunded, "needs_review": bool(review)}
        if admin:
            item.update(user_id=row.user_id, provider=row.provider, review=review)
        items.append(item)
    return items


def page(db, query, limit, offset, *, admin=False, now=None):
    rows = db.scalars(query.where(Order.sandbox.is_(mode() != "live")).order_by(Order.created_at.desc(), Order.code.desc()).offset(offset).limit(limit+1)).all()
    return {**display(db), "items": summaries(db, rows[:limit], admin=admin, now=now),
            "has_more": len(rows) > limit, "limit": limit, "offset": offset}


def order_detail(db, row, admin=False, event_limit=50, event_offset=0):
    result = {**display(db), **summaries(db, [row], admin=admin)[0]}
    plan = plans.get_version(db, row.package_code, row.version)
    result.update(term_count=plan.term_count, term_unit=plan.term_unit)
    sub = db.scalar(select(Subscription).where(Subscription.order_code == row.code))
    result["subscription"] = subscription_view(sub, billing.utc_now()) if sub else None
    refunds = db.scalars(select(Refund).where(Refund.order_code == row.code).order_by(Refund.created_at, Refund.id))
    result["refunds"] = [{"amount": r.amount, "state": r.state, "created_at": stamp(r.created_at),
                          "settled_at": stamp(r.settled_at),
                          **({"id": r.id, "actor_id": r.actor_id} if admin else {})} for r in refunds]
    if not admin:
        result.update(sales.detail(db, row, billing.utc_now()))
        # A previous support check can predate the start, expiry or refund of the term.
        if result["support_status"] in ("active", "scheduled", "ended") and sub:
            current = result["subscription"]["state"]
            if current == "scheduled":
                result["support_status"] = "scheduled"
            elif current in ("active", "grace"):
                result["support_status"] = "active"
            else:
                result["support_status"] = "ended"
        return result
    ev = m.AiOrderEvent
    events = db.scalars(select(ev).where(ev.order_code == row.code).order_by(ev.id)
                        .offset(event_offset).limit(event_limit+1)).all()
    result["events"] = [{"kind": e.kind, "before": e.before, "after": e.after,
                         "created_at": stamp(e.created_at)} for e in events[:event_limit]]
    result["has_more_events"] = len(events) > event_limit
    pay = m.AiPayment
    result["payments"] = [{
        "provider": p.provider, "amount": p.amount, "currency": p.currency,
        "state": p.state, "signature_valid": p.signature_valid, "created_at": stamp(p.created_at),
        "transaction_suffix": p.transaction_id[-4:], "sandbox": row.sandbox,
    } for p in db.scalars(select(pay).where(pay.order_code == row.code).order_by(pay.id))]
    return result


class Filters:
    def __init__(self, start: date | None = None, end: date | None = None,
                 package_code: str | None = Query(None, pattern=r"^[a-z][a-z0-9-]{0,31}$"),
                 user_id: int | None = Query(None, ge=1, le=2_147_483_647),
                 provider: str | None = Query(None, pattern="^(mock|vnpay|momo|momo_live|free)$"),
                 state: str | None = Query(None, max_length=24),
                 min_amount: int | None = Query(None, ge=0, le=9_999_999_999),
                 max_amount: int | None = Query(None, ge=0, le=9_999_999_999)):
        self.now = billing.utc_now()
        self.start, self.end = start, end
        if (state and state not in ORDER_STATES or state == "" or start and end and start > end
                or start and not 1970 <= start.year <= 9998 or end and not 1970 <= end.year <= 9998
                or min_amount is not None and max_amount is not None and min_amount > max_amount):
            raise HTTPException(422, "invalid_order_filters")
        self.zone = ZoneInfo(settings.app_timezone)
        self.criteria = [Order.sandbox.is_(mode() != "live")]
        for col, value in ((Order.package_code, package_code), (Order.user_id, user_id), (Order.provider, provider)):
            if value is not None:
                self.criteria.append(col == value)
        if state:
            expired = and_(Order.state.in_(billing.OPEN), Order.expires_at <= self.now)
            self.criteria.append(case((expired, "expired"), else_=Order.state) == state)
        if min_amount is not None:
            self.criteria.append(Order.amount >= min_amount)
        if max_amount is not None:
            self.criteria.append(Order.amount <= max_amount)

    def window(self, field, *, bounded=False):
        start, end = self.start, self.end
        if bounded:
            end = end or local_day(self.now)
            start = start or end - timedelta(days=29)
            if not 0 <= (end - start).days < 366:
                raise HTTPException(422, "invalid_payment_range")
        tests = list(self.criteria)
        if start:
            tests.append(field >= datetime.combine(start, time.min, self.zone).astimezone(timezone.utc))
        if end:
            after = end + timedelta(days=1)
            tests.append(field < datetime.combine(after, time.min, self.zone).astimezone(timezone.utc))
        return tests

    def orders(self, review=False, bounded=False):
        stmt = select(Order).where(*self.window(Order.created_at, bounded=bounded))
        if review:
            stmt = stmt.where(or_(Order.review.is_not(None), select(Refund.id).where(
                Refund.order_code == Order.code, or_(Refund.state == "review",
                    and_(Refund.state == SETTLED, Refund.settled_at.is_(None)))).exists()))
        return stmt


def revenue(db, filters):
    # Union the two ledgers, never multiply a charge by joining it to several refunds.
    charges = select(Order.package_code, Order.version, Order.paid_at.label("at"), Order.amount,
                     literal(False).label("is_refund")).where(Order.amount > 0, *filters.window(Order.paid_at, bounded=True))
    returns = select(Order.package_code, Order.version, Refund.settled_at, Refund.amount,
                     literal(True)).join(Refund, Refund.order_code == Order.code).where(
        Refund.state == SETTLED, *filters.window(Refund.settled_at, bounded=True))
    totals = CounterAmounts()
    daily, packages, versions = defaultdict(CounterAmounts), defaultdict(CounterAmounts), defaultdict(CounterAmounts)
    for code, version, at, amount, is_refund in db.execute(union_all(charges, returns).execution_options(yield_per=500)):
        day = utc(at).astimezone(filters.zone).date()
        for bucket in (totals, daily[day], packages[code], versions[(code, version)]):
            bucket.record(int(amount), is_refund)
    undated = db.scalar(select(func.count()).select_from(Refund).join(Order, Refund.order_code == Order.code)
                        .where(Refund.state == SETTLED, Refund.settled_at.is_(None), *filters.criteria))
    return {**display(db), "currency": "VND", "timezone": settings.app_timezone,
            "start": filters.start or (filters.end or local_day(filters.now)) - timedelta(days=29),
            "end": filters.end or local_day(filters.now), "totals": totals.values(),
            "by_day": [{"day": day, **v.values()} for day, v in sorted(daily.items())],
            "undated_refunds_excluded": undated,
            "by_package": [{"package_code": code, **v.values()} for code, v in sorted(packages.items())],
            "by_version": [{"package_code": k[0], "version": k[1], **v.values()} for k, v in sorted(versions.items())]}


class CounterAmounts:
    def __init__(self):
        self.gross = self.refunded = self.charges = self.refunds = 0

    def record(self, amount, refund):
        if refund:
            self.refunds += 1
            self.refunded += amount
        else:
            self.charges += 1
            self.gross += amount

    def values(self):
        return {"gross": self.gross, "refunded": self.refunded, "net": self.gross - self.refunded,
                "charges": self.charges, "refunds": self.refunds}


def csv_orders(db, filters):
    # Bounded, single-statement snapshot. Avoid a separate session after the response starts.
    paid_back = select(func.sum(Refund.amount)).where(Refund.order_code == Order.code,
                 Refund.state == SETTLED).scalar_subquery()
    stmt = filters.orders(bounded=True).with_only_columns(Order.code, Order.package_code, Order.version,
            Order.amount, Order.currency, Order.provider, Order.state, Order.created_at, Order.paid_at,
            Order.expires_at, Order.review, paid_back.label("refunded")).order_by(Order.created_at, Order.code)
    output = StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(("order_code", "package_code", "version", "amount_vnd", "refunded_vnd", "provider",
                     "state", "created_at", "paid_at", "review", "sandbox"))
    for index, row in enumerate(db.execute(stmt.limit(50001).execution_options(yield_per=500))):
        if index >= 50000:
            raise HTTPException(422, "narrow_export_range")
        values = (row.code, row.package_code, row.version, row.amount, int(row.refunded or 0), row.provider,
                  state_at(row, filters.now), stamp(row.created_at), stamp(row.paid_at), row.review, mode() != "live")
        writer.writerow("'" + v if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")) else v
                        for v in values)
    return output.getvalue()
