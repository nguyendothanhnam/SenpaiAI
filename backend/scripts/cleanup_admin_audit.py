"""Run from backend with python -m scripts.cleanup_admin_audit. Preview by default."""
import argparse
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.database import AdminAction, AdminOperationReceipt
from app.services.admin_access import audit, lock_access_changes
from app.services.ai_usage import dialect_insert


def cleanup(db, *, apply=False, reason="", now=None, batch=500):
    days = settings.admin_audit_retention_days
    if days is None:
        return 0
    if apply and not reason.strip():
        raise ValueError("reason required")
    if not 1 <= batch <= 500:
        raise ValueError("invalid batch")
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=days)
    if apply:
        lock_access_changes(db)
    rows = db.execute(select(AdminAction.id, AdminAction.actor_ref, AdminAction.after)
                      .where(AdminAction.created_at < cutoff)
                      .order_by(AdminAction.created_at, AdminAction.id).limit(batch)).all()
    if not apply or not rows:
        return len(rows)
    for _, actor, data in rows:
        if actor and isinstance(data, dict) and data.get("operation_id"):
            receipt = dialect_insert(db, AdminOperationReceipt).values(actor_id=actor, operation_id=data["operation_id"])
            db.execute(receipt.on_conflict_do_nothing())
    result = db.execute(delete(AdminAction).where(AdminAction.id.in_([row.id for row in rows]),
                                                 AdminAction.created_at < cutoff))
    if result.rowcount != len(rows):
        raise RuntimeError("batch changed, retry")
    audit(db, source="cli", target_id=None, action="audit_cleanup", before=None,
          after={"days": days, "cutoff": cutoff.isoformat(), "removed": len(rows), "reason": reason.strip()})
    return len(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--reason")
    args = parser.parse_args()
    with SessionLocal.begin() as session:
        count = cleanup(session)
        print("Eligible in batch:", count)
        if args.apply and count:
            reason = args.reason or input("Reason: ")
            if reason.strip() and input("Confirm retention cleanup [yes]: ") == "yes":
                print("Removed:", cleanup(session, apply=True, reason=reason))
