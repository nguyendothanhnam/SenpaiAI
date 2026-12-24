"""Deployment controls and conservative USD accounting for each paid HTTP attempt."""

import json
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_CEILING
from functools import lru_cache

from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError

from ..core.config import settings
from ..models.database import AiOperationsState, AiSpendMonth
from .ai_quota import AiPolicyError


@lru_cache(maxsize=8)
def rate_card(path, modified):
    try:
        card = json.loads(path.read_text(encoding="utf-8"), parse_float=Decimal)
        date.fromisoformat(card["updated_on"])
        if card["currency"] != "USD":
            raise ValueError
        prices = {}
        for model, rates in card["models"].items():
            amounts = Decimal(rates["input_usd_per_million"]), Decimal(rates["output_usd_per_million"])
            if any(not value.is_finite() or not 0 <= value <= 100000 for value in amounts):
                raise ValueError
            prices[model] = amounts
        return prices
    except (OSError, KeyError, TypeError, ValueError, AttributeError, InvalidOperation):
        return {}


def get_rate(provider, model):
    path = settings.ai_prices_file
    try:
        modified = path.stat().st_mtime_ns
    except OSError:
        return None
    return rate_card(path, modified).get(f"{provider}:{model}")


def cost(rate, inputs, outputs):
    # USD per million tokens has the same numeric scale as micro-USD per token.
    return int(Decimal(rate[0] * inputs + rate[1] * outputs).to_integral_value(rounding=ROUND_CEILING))


def controls(db):
    state = db.get(AiOperationsState, 1)
    return {"disabled": bool(state and state.disabled),
            "disabled_features": state.disabled_features if state else []}


def quota_mode(db):
    state = db.get(AiOperationsState, 1)
    return state.quota_mode if state and state.quota_mode is not None else settings.ai_quota_mode


def lock_controls(db):
    from .ai_usage import dialect_insert
    row = AiOperationsState
    stmt = dialect_insert(db, row).values(id=1, disabled=False, disabled_features=[])
    db.execute(stmt.on_conflict_do_nothing(index_elements=["id"]))
    db.execute(update(row).where(row.id == 1).values(disabled=row.disabled))
    return db.get(row, 1, populate_existing=True)


def budget_status(db, day):
    balance = db.get(AiSpendMonth, day.replace(day=1))
    used = balance.microusd if balance else 0
    cap = settings.ai_monthly_budget_microusd
    return {"month": day.replace(day=1), "estimated_microusd": used, "limit_microusd": cap,
            "alert_thresholds_reached": sorted({threshold for threshold in settings.ai_budget_alert_percent
                if cap is not None and 0 < threshold <= 100 and used * 100 >= threshold * cap})}


def before_call(factory, feature, *, reserved=None):
    from .ai_usage import dialect_insert, local_day
    if reserved is not None and settings.app_environment == "production" and settings.ai_monthly_budget_microusd is None:
        raise AiPolicyError("ai_policy_unavailable", 503, fallback=True)
    if factory is None:
        if reserved is not None:
            raise AiPolicyError("ai_policy_unavailable", 503, fallback=True)
        return None
    try:
        with factory() as db, db.begin():
            state = controls(db) if reserved is None else lock_controls(db)
            disabled = state["disabled"] if isinstance(state, dict) else state.disabled
            disabled_features = state["disabled_features"] if isinstance(state, dict) else state.disabled_features
            if disabled or feature in disabled_features:
                raise AiPolicyError("ai_emergency_disabled", 503, fallback=True)
            cap = settings.ai_monthly_budget_microusd
            if cap is None and reserved is None:
                return None
            day = local_day()
            status = budget_status(db, day)
            used = status["estimated_microusd"]
            if cap is not None and (used >= cap or used + (reserved or 0) > cap):
                raise AiPolicyError("ai_system_budget_exhausted", 429, fallback=True,
                                    kind="system_budget_microusd", limit=cap, used=used)
            if reserved is not None:
                month = status["month"]
                stmt = dialect_insert(db, AiSpendMonth).values(month=month, microusd=reserved)
                db.execute(stmt.on_conflict_do_update(index_elements=["month"],
                    set_={"microusd": AiSpendMonth.microusd + reserved}))
                return month
    except SQLAlchemyError:
        if (reserved is None and settings.app_environment != "production" and settings.ai_quota_mode != "enforce"
                and settings.ai_monthly_budget_microusd is None and not settings.ai_external_features):
            return None
        raise AiPolicyError("ai_policy_unavailable", 503, fallback=True) from None


def reconcile(factory, month, reserved, charged):
    if reserved != charged:
        with factory() as db, db.begin():
            lock_controls(db)
            db.execute(update(AiSpendMonth).where(AiSpendMonth.month == month)
                       .values(microusd=AiSpendMonth.microusd + charged - reserved))
