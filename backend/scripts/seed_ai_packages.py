"""Run from backend with python -m scripts.seed_ai_packages. Read-only unless explicitly confirmed."""
import argparse

from pydantic import TypeAdapter
from sqlalchemy import inspect, select
from sqlalchemy.exc import SQLAlchemyError

from app.core.ai_package_presets import LABELS, LIMITS, TERM_DAYS, policy
from app.core.database import SessionLocal
from app.models import database as m
from app.models.ai_package import Configuration, FEATURES, LIMIT_KINDS, Offer, Reason
from app.services import ai_packages as plans
from app.services.admin_access import audit, lock_access_changes
from app.services.admin_audit import safe_text
from app.services.ai_operations import quota_mode

CONFIRM = "default,standard,pro"


def existing_free_users(db, now):
    catalog = plans.EffectiveVersions(db, now)
    assigned = {}
    for row in db.scalars(plans.assignment_query(now)):
        if row.user_id not in assigned and (pair := catalog.pick(row)):
            assigned[row.user_id] = (pair[0].code, pair[1].number)
    fallback = catalog.latest.get(plans.default_code(db))
    key = (fallback[0].code, fallback[1].number) if fallback else None
    return [uid for uid in db.scalars(select(m.User.id)) if assigned.get(uid, key) == ("default", 1)]


def initial_changes(version):
    """Only the migration's untouched, all-features placeholder is a feature-list blank."""
    if version.initial_defaults is not None:
        return {}
    raw = version.configuration
    defaults = policy("default")
    pristine = (not version.created_by and not version.notes and not version.for_sale
                and not any(raw.get(key) for key in Configuration.model_fields if key.startswith("models_"))
                and all(raw.get(k) is None for k in LIMIT_KINDS)
                and raw.get("allowed_features") == list(FEATURES))
    return {key: value for key, value in defaults.items()
            if raw.get(key) is None or (key == "allowed_features" and pristine)}


def seed(db, *, apply=False, reason=None):
    """Caller owns the transaction. Preview only reads. Requires revision 0056."""
    if not inspect(db.connection()).has_table(m.AiFreePolicySnapshot.__tablename__):
        raise ValueError("migration_0056_required")
    if apply:
        reason = safe_text(TypeAdapter(Reason).validate_python(reason))
        lock_access_changes(db)
    now = plans.utc_now()
    report = {"mode": quota_mode(db), "default": plans.default_code(db),
              "counts": {f"{key[0]}@{key[1]}": n for key, n in plans.effective_counts(db, now).items()},
              "preserved_accounts": 0, "changes": [], "skipped": []}
    if report["default"] != "default":
        raise ValueError("custom_default_preserved")
    package = db.get(m.AiPackage, "default")
    first = db.get(m.AiPackageVersion, ("default", 1))
    if not (package and first):
        raise ValueError("active_default_v1_required")

    def record(action, before, after):
        report["changes"].append([action, after.get("package_code") or after.get("code")])
        if apply and action == "ai_version_seeded":
            plans.record_initial_policy(db, before, after, reason)
        elif apply:
            audit(db, source="cli", target_id=None, action=action, before=before, after={**after, "reason": reason})

    # A matching code may already be an unrelated administrator-created package.
    for code in LIMITS:
        item = db.get(m.AiPackage, code)
        label = LABELS[code]["vi"]
        if item:
            if code != "default":
                report["skipped"].append(code)
                continue
            if first.initial_defaults is not None:
                report["skipped"].append(code)
                continue
            fields = plans.package_view(item)
            updated = {**fields}
            if item.name.strip() in {"", "Default"}:
                updated["name"] = label["name"]
            if not item.description.strip():
                updated["description"] = label["description"]
            if updated != fields:
                record("ai_package_changed", fields, updated)
                if apply:
                    item.name, item.description = updated["name"], updated["description"]
            patch = initial_changes(first) if first.state == "active" and package.enabled else {}
            if not patch:
                continue
            original = Configuration.model_validate(first.configuration)
            revised = {**first.configuration, **patch}
            Configuration.model_validate(revised)
            accounts = existing_free_users(db, now)
            report["preserved_accounts"] = len(accounts)
            before = plans.version_view(first)
            record("ai_version_seeded", before, dict(before, configuration=revised, preserved_accounts=len(accounts)))
            if apply:
                saved = set(db.scalars(select(m.AiFreePolicySnapshot.user_id)))
                previous = {key: getattr(original, key) for key in patch}
                db.add_all(m.AiFreePolicySnapshot(user_id=uid, previous=previous)
                           for uid in accounts if uid not in saved)
                first.initial_defaults = patch
            continue

        if db.scalar(select(m.AiPackageAssignment.id).where(m.AiPackageAssignment.package_code == code).limit(1)):
            raise ValueError("unresolved_assignment")
        item = m.AiPackage(code=code, name=label["name"], description=label["description"], enabled=True)
        configuration = Configuration.model_validate(policy(code)).model_dump()
        offer = Offer(confirm=True, reason=reason or "preview", request_key="seed-v1-" + code,
                      display_name=item.name, benefits=item.description, price_vnd=LIMITS[code][5],
                      tier=LIMITS[code][6], term_unit="day", term_count=TERM_DAYS)
        version = m.AiPackageVersion(package_code=code, number=1, state="active", configuration=configuration,
                                     created_at=now, effective_at=now, activated_at=now, notes="", for_sale=True,
                                     **offer.model_dump(include=set(plans.OFFER_FIELDS)))
        record("ai_package_created", None, plans.package_view(item))
        record("ai_offer_activation", None, plans.version_view(version))
        record("ai_version_activated", None, plans.version_view(version))
        if apply:
            db.add(item)
            db.flush()
            db.add(version)
            db.flush()
    if apply:
        db.flush()
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    parser.add_argument("--confirm")
    parser.add_argument("--reason")
    args = parser.parse_args()
    if args.apply and (args.confirm != CONFIRM or not (args.reason or "").strip()):
        parser.error("Use --confirm default,standard,pro and --reason with --apply")
    try:
        with SessionLocal.begin() as db:
            result = seed(db, apply=args.apply, reason=args.reason)
    except (ValueError, SQLAlchemyError) as exc:
        parser.exit(1, "Seed aborted. Check migration, default v1, configuration and conflicts. "
                       + type(exc).__name__ + "\n")
    print("Applied" if args.apply else "Preview", result)


if __name__ == "__main__":
    main()
