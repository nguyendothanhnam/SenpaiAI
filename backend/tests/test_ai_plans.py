"""The previous plan response remains readable and cannot enforce a quota."""

from app.api import ai_plans
from app.models import database as m
from app.services import ai_plans as plans
from datetime import datetime, timezone
from sqlalchemy import create_engine
from sqlalchemy.orm import Session


def test_existing_plan_limit_is_ignored_and_no_admin_writes_are_exposed():
    engine = create_engine("sqlite://")
    m.Base.metadata.create_all(engine, tables=[
        m.User.__table__, m.AiPlanVersion.__table__, m.AiPlanAssignment.__table__, m.AiUsageDaily.__table__,
    ])
    with Session(engine) as db:
        user = m.User(email="legacy@example.test", username="legacy", hashed_password="test")
        db.add(user)
        db.add(m.AiPlanVersion(plan_code="default", version=1, monthly_limit=0, published_at=datetime.now(timezone.utc)))
        db.commit()
        response = ai_plans.own_plan(user, db)
        assert response == {**plans.summary(db, user.id), "can_manage": False}
        assert response["version"] == 1 and response["monthly_limit"] is None
    assert [(route.path, route.methods) for route in ai_plans.router.routes] == [
        ("/ai-plans/me", {"GET"}), ("/ai-plans/effective", {"GET"}),
    ]
    engine.dispose()
