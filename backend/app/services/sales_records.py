"""Bilingual checkout publication, server-owned consent and financial documents."""
import hashlib
import json
import re
from datetime import timedelta
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select

from ..core.config import settings
from ..models import database as m
from .ai_packages import stamp, utc
from .payment_gateways import mode

LANGUAGES = ("vi", "en")
RECORD = m.OrderRecord
LABELS = {lang: json.loads((Path(__file__).parents[1] / "i18n" / lang / "payments.json").read_text("utf8"))
          for lang in LANGUAGES}


def publication():
    seller = {"name": settings.seller_name.strip(), "tax_id": settings.seller_tax_id.strip(),
              "address": settings.seller_address.strip(), "email": settings.seller_support_email.strip(),
              "included": settings.seller_tax_included}
    if not re.fullmatch(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}", seller["email"]):
        seller["email"] = ""
    doc = {"revision": settings.payment_policy_revision, "seller": seller,
           "draft": not settings.payment_policy_approved, "days": settings.financial_retention_days,
           "documents": {lang: LABELS[lang]["legal"] for lang in LANGUAGES}}
    digest = hashlib.sha256(json.dumps(doc, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]
    return {**doc, "version": doc["revision"] + "-" + digest}


def ready(doc):
    s = doc["seller"]
    return bool(s["name"] and s["address"] and s["email"]
                and s["included"] is not None and not doc["draft"] and doc["days"]
                and not doc["revision"].lower().startswith("draft"))


def accepts(agreement):
    content = publication()
    if not agreement or agreement.get("accepted") is not True or agreement.get("language") not in LANGUAGES:
        raise HTTPException(422, "agreement_required")
    if agreement.get("version") != content["version"]:
        raise HTTPException(409, "agreement_changed")
    if mode() == "live" and not ready(content):
        raise HTTPException(503, "seller_not_ready")
    return content


def deadline(now, days):
    return now + timedelta(days=days) if days else None


def capture(db, order, user, agreement, content, now):
    # No payment tokens, headers, IP address or full email in the checkout record.
    first = (user.email or "")[:1]
    record = RECORD(order_code=order.code, receipt_number="BN-" + order.code,
                    publication=content, language=agreement["language"], accepted_at=now,
                    policy_version=content["version"], review_after=deadline(now, content["days"]),
                    buyer={"account": user.username if "@" not in user.username else str(user.id),
                           "email": first + "***"})
    db.add(record)
    db.flush()


def issued(db, order, now):
    if not order.amount:
        return
    record = db.get(RECORD, order.code)
    if record:
        record.review_after = deadline(now, record.publication.get("days") if record.publication else None)
    user = db.get(m.User, order.user_id)
    if not user:
        return
    labels = LABELS.get(user.ui_language, LABELS["vi"])
    db.add(m.Notification(user_id=user.id, type="ai_receipt", title=labels["receipt_ready"],
                          body=labels["receipt_link"], url="/payments/orders/" + order.code,
                          data={"event": "receipt_ready", "sandbox": order.sandbox},
                          dedupe_key="receipt:" + order.code, created_at=now))


def maintenance(db, now):
    """Erase only optional buyer copies. Never delete money, event or entitlement rows."""
    for row in db.scalars(select(RECORD).where(RECORD.review_after <= now, RECORD.buyer.is_not(None))
                          .order_by(RECORD.review_after).limit(500).with_for_update()):
        row.buyer = None


def detail(db, order, now):
    row = db.get(RECORD, order.code)
    consent = bool(row and row.accepted_at and row.publication)
    result = {"consent": None, "receipt": None, "support_status": row.support_status if row else None}
    if consent:
        result["consent"] = {"version": row.policy_version, "at": stamp(row.accepted_at), "language": row.language,
                             "publication": row.publication}
    if not order.amount or not order.paid_at or order.state not in ("paid", "partially_refunded", "refunded"):
        return result
    info = row.publication if consent else publication()
    buyer = row.buyer if row and order.user_id and (not row.review_after or utc(row.review_after) > now) else None
    if (not consent and order.user_id
            and (not info["days"] or deadline(utc(order.paid_at), info["days"]) > now)):
        buyer = {"account": str(order.user_id), "email": None}
    result["receipt"] = {
        "number": row.receipt_number if row else "BN-" + order.code, "buyer": buyer, "legacy": not consent,
        "seller": info["seller"], "draft": info["draft"], "issued_at": stamp(order.paid_at),
        "words": {lang: amount_words(order.amount, lang) for lang in LANGUAGES},
    }
    return result


def amount_words(value, lang):
    """Whole dong, including the maximum plan price of 9,999,999,999."""
    if type(value) is not int or not 0 <= value <= 9_999_999_999 or lang not in LANGUAGES:
        raise ValueError("invalid_money")
    names = LABELS[lang]["numerals"]
    digits = names["digits"]
    groups = []
    while value:
        value, tail = divmod(value, 1000)
        groups.append(tail)
    words = []
    for level in reversed(range(len(groups))):
        if not groups[level]:
            continue
        hundred, rest = divmod(groups[level], 100)
        tens, unit = divmod(rest, 10)
        if hundred or (lang == "vi" and words and rest < 100):
            words.extend([digits[hundred], names["hundred"]])
        if lang == "en":
            if tens == 1:
                words.append(names["teens"][unit])
            elif tens:
                words.append(names["tens"][tens] + ("-" + digits[unit] if unit else ""))
            elif unit:
                words.append(digits[unit])
        else:
            if tens >= 2:
                words.extend([digits[tens], names["tens"]])
            elif tens == 1:
                words.append(names["ten"])
            elif unit and words:
                words.append(names["zeroTen"])
            if unit:
                if unit == 5 and tens:
                    words.append(names["finalFive"])
                elif unit == 1 and tens > 1:
                    words.append(names["finalOne"])
                else:
                    words.append(digits[unit])
        if level:
            words.append(names["scale"][level])
    text = " ".join((words or [digits[0]]) + [names["currency"]])
    return text[0].upper() + text[1:]
