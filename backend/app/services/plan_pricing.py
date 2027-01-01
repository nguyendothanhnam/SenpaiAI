"""Publish a snapshot of a paid plan under the package/order writer lock."""
from hashlib import sha256
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field
from sqlalchemy import func, select

from ..models import database as m
from ..models.ai_package import Confirmed, Reason

# MoMo Developers v3, captureWallet /v2/gateway/api/create, integer VND.
MIN_VND = 1_000
MAX_VND = 50_000_000
TRIAL_PRICES = {"standard": 2_000, "pro": 5_000}


class Publication(Confirmed):
    source: int = Field(strict=True, ge=1)
    kind: Literal["trial", "official"]
    price_vnd: int = Field(strict=True, ge=0, le=MAX_VND)
    days: int = Field(strict=True, ge=1, le=365)
    users: int = Field(strict=True, ge=0)
    request_id: UUID
    reason: Reason


def trial(row):
    # ':' is excluded from general offer request keys. This namespace belongs to the server.
    return bool(row and (row.offer_key or "").startswith("trial:"))


def check_price(amount):
    if amount < MIN_VND:
        raise HTTPException(422, "momo_minimum_1000")
    if amount > MAX_VND:
        raise HTTPException(422, "momo_maximum_exceeded")


def pending(db, row):
    order = m.AiOrder
    return db.scalar(select(func.count()).select_from(order).where(
        order.package_code == row.package_code, order.version == row.number,
        order.state.in_(("created", "pending"))))


def check_transition(db, old):
    if not trial(old):
        return
    if pending(db, old):
        raise HTTPException(409, "trial_pending_orders")


def publish(admin, code, body):
    from . import ai_packages as plans

    db = admin.db
    check_price(body.price_vnd)
    if body.kind == "official" and body.days < 30:
        raise HTTPException(422, "short_trial_only")
    # Identical retries return the original snapshot, even after it has been superseded.
    operation = sha256(f"{admin.actor}:{body.request_id}".encode()).hexdigest()[:32]
    fingerprint = sha256(f"{body.source}:{body.users}:{body.reason}".encode()).hexdigest()[:16]
    key = f"{body.kind}:{operation}:{fingerprint}"
    version = m.AiPackageVersion
    previous = db.scalar(select(version).where(version.offer_key == key))
    if previous:
        if (previous.package_code, previous.price_vnd, previous.term_count) != (code, body.price_vnd, body.days):
            raise HTTPException(409, "offer_key_conflict")
        return plans.version_view(previous)
    if db.scalar(select(version.number).where(version.offer_key.like(f"%:{operation}:%")).limit(1)):
        raise HTTPException(409, "offer_key_conflict")
    current = plans.current_row(db, code)
    if (not current or current.number != body.source or not current.for_sale or not current.price_vnd
            or not plans.get_package(db, code).enabled or plans.default_code(db) == code):
        raise HTTPException(409, "price_source_changed")
    if body.kind == "official" and not trial(current):
        raise HTTPException(409, "price_source_changed")
    if db.scalar(select(version.number).where(version.package_code == code, version.state == "draft",
                                             version.effective_at.is_not(None)).limit(1)):
        raise HTTPException(409, "price_schedule_exists")
    check_transition(db, current)
    count = plans.effective_counts(db, admin.now).get((code, current.number), 0)
    if count != body.users:
        raise HTTPException(409, "price_source_changed")
    if (body.price_vnd == current.price_vnd and current.term_unit == "day"
            and current.term_count == body.days and trial(current) == (body.kind == "trial")):
        raise HTTPException(409, "price_unchanged")
    number = db.scalar(select(func.max(version.number)).where(version.package_code == code)) + 1
    row = version(package_code=code, number=number, state="draft", created_at=admin.now,
                  created_by=admin.actor, configuration=current.published_policy,
                  notes="giá thử nghiệm" if body.kind == "trial" else "giá chính thức",
                  for_sale=True, offer_key=key, price_vnd=body.price_vnd, term_count=body.days,
                  term_unit="day", display_name=current.display_name, benefits=current.benefits, tier=current.tier)
    if not plans.valid_scheduled_version(row):
        raise HTTPException(422, "invalid_ai_package_request")
    db.add(row)
    admin.log("ai_offer_activation", plans.version_view(current), plans.version_view(row), reason=body.reason)
    db.flush()
    plans.activate_now(db, row, admin.now, admin.actor)
    return plans.version_view(row)
