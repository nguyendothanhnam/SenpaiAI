from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.core.ai_package_presets import ACCESS, LABELS, policy
from app.models import database as m
from app.services import ai_packages as plans, billing_reports
from app.services.ai_operations import quota_mode
from scripts.seed_ai_packages import seed, initial_changes
from test_ai_packages import fixture, PACKAGE, create_plan, assign  # noqa: F401


def apply(db):
    return seed(db, apply=True, reason="Initial package setup")


def test_preview_migration_repeat_and_effective_policy(fixture):
    client, factory, clock, ids, (admin, learner, _) = fixture
    with factory.begin() as db:
        initial = {uid: plans.effective_policy(db, uid)[2:] for uid in ids}
        mode = quota_mode(db)
        assert seed(db)["changes"]
        assert not db.new and not db.dirty
        assert not db.get(m.AiPackage, "pro")
        with Operations.context(MigrationContext.configure(db.connection())):
            spec = spec_from_file_location("seed_migration", Path(__file__).parents[1] / "alembic/versions/0056_ai_package_seed.py")
            revision = module_from_spec(spec)
            spec.loader.exec_module(revision)
            revision.upgrade()
            revision.upgrade()
        assert apply(db)["preserved_accounts"] == len(ids)
    with factory.begin() as db:
        assert not apply(db)["changes"]
        assert not seed(db)["changes"]
        assert db.scalar(sa.select(sa.func.count()).select_from(m.AiPackage)) == 3
        assert db.scalar(sa.select(sa.func.count()).select_from(m.AiPackageVersion)) == 3
        assert not db.scalar(sa.select(m.AiPackageAssignment.id))
        assert quota_mode(db) == mode
        assert plans.default_code(db) == "default"
        for uid in ids:
            assert plans.effective_policy(db, uid)[2:] == initial[uid]
        for code, price in (("default", 0), ("standard", 49_000), ("pro", 99_000)):
            row = db.get(m.AiPackageVersion, (code, 1))
            assert row.state == "active" and row.activated_at
            assert row.for_sale == (code != "default")
            assert row.price_vnd == price
            if price:
                assert (row.term_count, row.term_unit) == (30, "day")
            assert db.get(m.AiPackage, code).name == LABELS[code]["vi"]["name"]
            assert row.published_policy["allowed_features"] == ACCESS[code]
            assert all(row.published_policy[k] == v for k, v in policy(code).items())
            assert not row.configuration.get("models_by_feature") and not row.configuration.get("models_by_task")
        assert plans.effective_policy(db, 987654)[3]["daily_tokens"] == 20_000
        old = billing_reports.membership(db, ids[1])["current"]
        assert old["daily_tokens"] is None
        view = plans.usage_view(db, db.get(m.User, ids[1]))
        assert view["legacy_policy"]
        assert view["limits"]["daily_tokens"] is None
        assert view["published_limits"]["daily_tokens"] == 20_000
        assert view["published_limits"]["monthly_tokens"] == 300_000
        assert [value["code"] for value in old["features"]] == initial[ids[1]][0].allowed_features
        new = billing_reports.membership(db, 987654)["current"]
        assert new["daily_tokens"] == 20_000
        assert [value["code"] for value in new["features"]] == ACCESS["default"]
        events = db.scalars(sa.select(m.AdminAction).where(m.AdminAction.source == "cli")).all()
        assert len(events) == 8 and all(x.actor_ref is None and x.after["reason"] for x in events)
        assert {p["package_code"] for p in billing_reports.catalog(db)["items"]} == {"standard", "pro"}
    assert client.get(PACKAGE + "?compare=true", headers=learner).status_code == 403
    data = client.get(PACKAGE + "?compare=true&limit=1", headers=admin).json()
    assert [p["code"] for p in data["comparison"]] == ["default", "standard", "pro"]
    assert data["comparison"][0]["users_using"] == 2
    assert data["comparison"][2]["offer"]["price_vnd"] == 99_000
    assert assign(client, admin, [ids[1]]).is_success
    with factory.begin() as db:
        assert plans.effective_policy(db, ids[1])[3]["monthly_tokens"] == 1_500_000


def test_custom_policy_assignment_and_existing_plan_survive(fixture):
    client, factory, _, ids, (admin, _, _) = fixture
    create_plan(client, admin, config={"daily_tokens": 991})
    assert assign(client, admin, [ids[1]]).is_success
    with factory.begin() as db:
        item = db.get(m.AiPackage, "default")
        item.name, item.description = "Local", "Custom text"
        version = db.get(m.AiPackageVersion, ("default", 1))
        # Use a transient policy to emulate a customized installation. The fixture's
        # deployed row is protected by migration 0046's active-version trigger.
        custom = m.AiPackageVersion(configuration=dict(version.configuration, daily_tokens=543, allowed_features=["chat"]),
                                    notes="Custom")
        patch = initial_changes(custom)
        assert "daily_tokens" not in patch and "allowed_features" not in patch
        assert patch["monthly_tokens"] == 300_000
        custom.configuration = dict(version.configuration, max_tokens_per_request=707)
        assert "allowed_features" not in initial_changes(custom)
        db.flush()
        before = {uid: plans.effective_policy(db, uid)[2:] for uid in ids}
        assert apply(db)["skipped"] == ["standard"]
        assert (item.name, item.description) == ("Local", "Custom text")
        assert version.configuration["daily_tokens"] is None
        assert version.published_policy["monthly_tokens"] == 300_000
        assert db.get(m.AiPackageVersion, ("standard", 1)).configuration["daily_tokens"] == 991
        assert all(plans.effective_policy(db, uid)[2:] == before[uid] for uid in ids)
        assert not apply(db)["changes"]


def test_apply_requires_reason_and_rolls_back_on_failure(fixture):
    _, factory, *_ = fixture
    with pytest.raises(ValueError), factory.begin() as db:
        seed(db, apply=True, reason="  ")
    with pytest.raises(RuntimeError), factory.begin() as db:
        apply(db)
        raise RuntimeError("simulate failure")
    with factory() as db:
        assert not db.get(m.AiPackage, "pro")
        assert not db.scalar(sa.select(m.AiFreePolicySnapshot.user_id))
        assert db.get(m.AiPackage, "default").name == "Default"
