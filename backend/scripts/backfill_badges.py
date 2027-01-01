"""Inspect or backfill badge eligibility for existing active accounts."""

import argparse
import logging

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.database import User
from app.services.badges import evaluate


def backfill(sessions, *, user_id=None, apply=False, notify=False, batch_size=100):
    counts = {"accounts": 0, "badges": 0, "errors": 0}
    last_id = 0
    while True:
        with sessions() as db:
            query = select(User.id).where(User.id > last_id, User.is_active.is_(True))
            if user_id is not None:
                query = query.where(User.id == user_id)
            ids = db.scalars(query.order_by(User.id).limit(batch_size)).all()
        if not ids:
            return counts
        for account in ids:
            counts["accounts"] += 1
            try:
                with sessions() as db:
                    _, eligible = evaluate(db, account, apply=apply, notify=notify)
                counts["badges"] += len(eligible)
            except Exception:
                counts["errors"] += 1
                logging.exception("Badge backfill failed for user %s", account)
        last_id = ids[-1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user-id", type=int)
    parser.add_argument("--apply", action="store_true", help="Grant badges and ledger rewards. Default is read-only.")
    parser.add_argument("--notify", action="store_true", help="Also create in-app notifications when applying.")
    args = parser.parse_args()
    if args.notify and not args.apply:
        parser.error("--notify requires --apply")
    result = backfill(SessionLocal, user_id=args.user_id, apply=args.apply, notify=args.notify)
    print(f"{'apply' if args.apply else 'preview'}: {result}")
    return int(result["errors"] > 0)


if __name__ == "__main__":
    raise SystemExit(main())
