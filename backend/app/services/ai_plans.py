"""Read the earlier plan structures for client and export compatibility."""

from sqlalchemy import func, select

from ..models.database import AiPlanAssignment, AiPlanVersion, AiUsageDaily
from .ai_usage import local_day


def summary(db, user_id):
    period = local_day().replace(day=1)
    assignment = db.get(AiPlanAssignment, user_id)
    code = assignment.plan_code if assignment else "default"
    version = db.scalar(select(AiPlanVersion.version).where(AiPlanVersion.plan_code == code)
                        .order_by(AiPlanVersion.version.desc()).limit(1))
    daily = AiUsageDaily
    used = db.scalar(select(func.coalesce(func.sum(daily.input_tokens + daily.output_tokens), 0))
                     .where(daily.user_id == user_id, daily.day >= period))
    return {"user_id": user_id, "plan_code": code, "version": version or 0,
            "monthly_limit": None, "period": period, "charged_tokens": int(used), "remaining_tokens": None}
