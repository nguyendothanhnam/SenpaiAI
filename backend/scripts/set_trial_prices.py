"""Preview by default. Bootstrap only the original standard and pro offers."""
import argparse
from uuid import NAMESPACE_URL, uuid5

from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError

from app.core.database import SessionLocal
from app.services import ai_packages as plans, plan_pricing as prices
from app.services.admin_access import lock_access_changes


def install(db, apply=False):
    if apply:
        lock_access_changes(db)
    admin = plans.PackageAdmin(db, None)
    for code, price in prices.TRIAL_PRICES.items():
        current = plans.current_row(db, code)
        if not current or not current.for_sale:
            raise HTTPException(409, "missing_paid_plan")
        if prices.trial(current) and (current.price_vnd, current.term_count, current.term_unit) == (price, 30, "day"):
            print(code, current.number, price, "already_active")
            continue
        if current.number != 1:
            raise HTTPException(409, "price_source_changed")
        body = prices.Publication(source=current.number, price_vnd=price, days=30, kind="trial",
                                  users=plans.effective_counts(db, admin.now).get((code, current.number), 0),
                                  request_id=uuid5(NAMESPACE_URL, "senpaiai:trial:30:" + code),
                                  confirm=True, reason="Khởi tạo giá thử nghiệm 30 ngày theo yêu cầu")
        if apply:
            result = prices.publish(admin, code, body)
            if result["state"] != "active":
                raise HTTPException(409, "price_source_changed")
            print(code, result["number"], price, "staged")
        else:
            prices.check_price(price)
            print(code, current.number, current.price_vnd, "->", price, "30 days",
                  "users", body.users, "pending", prices.pending(db, current))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    try:
        with SessionLocal() as session:
            install(session, args.apply)
            if args.apply:
                session.commit()
                print("committed")
    except HTTPException as exc:
        raise SystemExit(exc.detail) from None
    except SQLAlchemyError:
        raise SystemExit("database_error") from None
