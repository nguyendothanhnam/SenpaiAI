"""Payment gateway dispatch. Browser redirects are never payment evidence."""

import hashlib
import hmac
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import timedelta, timezone
from ipaddress import ip_address
from typing import Protocol
from urllib.parse import urlencode, urlsplit

import httpx

from ..core.config import settings
from .ai_packages import utc, utc_now

logger = logging.getLogger(__name__)
_dev_key = secrets.token_bytes(32)


class GatewayUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Notice:
    code: str
    transaction: str
    amount: int
    currency: str
    state: str


class Gateway(Protocol):
    def checkout(self, order, ip: str) -> str: ...
    def verify(self, fields: dict[str, str]) -> Notice: ...
    def query(self, order) -> str: ...
    def refund(self, order, transaction: str, refund) -> str: ...


def digest(key, data):
    return hmac.new(key, data.encode("utf-8"), hashlib.sha512).hexdigest()


def verify_digest(expected, supplied):
    if not re.fullmatch("[0-9a-fA-F]{128}", supplied) or not hmac.compare_digest(expected, supplied.lower()):
        raise ValueError("invalid_notification")


class MockGateway:
    def __init__(self):
        key = settings.payment_mock_secret.get_secret_value()
        if settings.app_environment == "production":
            raise GatewayUnavailable()
        self.key = key.encode() if key else _dev_key

    def checkout(self, order, ip):
        # Opening the simulator is a separate capability from knowing a financial reference.
        ticket = digest(self.key, "checkout:" + order.code + ":" + str(order.user_id))
        return "/api/payments/mock/" + order.code + "." + ticket

    def simulate(self, order, state):
        data = dict(code=order.code, transaction="M" + order.code, amount=str(order.amount),
                    currency="VND", state=state)
        data["signature"] = digest(self.key, urlencode(sorted(data.items())))
        return data

    def verify(self, fields):
        data = dict(fields)
        signature = data.pop("signature", "")
        verify_digest(digest(self.key, urlencode(sorted(data.items()))), signature)
        if set(data) != {"code", "transaction", "amount", "currency", "state"} or not (
                re.fullmatch("[a-f0-9]{32}", data["code"]) and re.fullmatch("[A-Za-z0-9]{1,64}", data["transaction"])
                and re.fullmatch("[0-9]{1,12}", data["amount"]) and data["currency"] in {"VND", "USD"}
                and data["state"] in {"paid", "failed", "cancelled", "expired"}):
            raise ValueError("invalid_notification")
        return Notice(data["code"], data["transaction"], int(data["amount"]), data["currency"], data["state"])

    def query(self, order):
        return order.state

    def refund(self, order, transaction, refund):
        return "succeeded"


def local_time(dt):
    return utc(dt).astimezone(timezone(timedelta(hours=7))).strftime("%Y%m%d%H%M%S")


def canonical(fields):
    return urlencode(sorted(fields.items())).replace("~", "%7E")


class VnPaySandbox:
    pay_url = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html"
    api_url = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"

    def __init__(self):
        self.key = settings.vnpay_hash_secret.get_secret_value().encode()
        self.terminal = settings.vnpay_tmn_code
        self.return_url = settings.vnpay_return_url
        self.server_ip = settings.vnpay_server_ip
        if not self.key or not re.fullmatch("[a-zA-Z0-9]{8}", self.terminal) or not self.return_url.startswith("https://"):
            raise GatewayUnavailable()
        try:
            url = urlsplit(self.return_url)
            if not url.hostname or url.username or url.password or url.query or url.fragment or len(self.return_url) > 255:
                raise ValueError()
            ip_address(self.server_ip)
        except ValueError:
            raise GatewayUnavailable() from None

    def checkout(self, order, ip):
        fields = dict(vnp_Version="2.1.0", vnp_Command="pay", vnp_TmnCode=self.terminal,
                      vnp_Amount=str(order.amount * 100), vnp_CurrCode="VND", vnp_TxnRef=order.code,
                      vnp_OrderInfo="SenpaiAI TEST " + order.code, vnp_OrderType="other", vnp_Locale="vn",
                      vnp_ReturnUrl=self.return_url, vnp_IpAddr=str(ip_address(ip)),
                      vnp_CreateDate=local_time(order.created_at), vnp_ExpireDate=local_time(order.expires_at))
        data = canonical(fields)
        return self.pay_url + "?" + data + "&vnp_SecureHash=" + digest(self.key, data)

    def verify(self, fields):
        data = dict(fields)
        signature = data.pop("vnp_SecureHash", "")
        data.pop("vnp_SecureHashType", None)
        verify_digest(digest(self.key, canonical(data)), signature)
        ref, txn, amount = data["vnp_TxnRef"], data["vnp_TransactionNo"], data["vnp_Amount"]
        response, status = data["vnp_ResponseCode"], data["vnp_TransactionStatus"]
        if (data["vnp_TmnCode"] != self.terminal or not re.fullmatch("[a-f0-9]{32}", ref)
                or not re.fullmatch("[0-9]{1,12}", amount) or int(amount) % 100
                or not re.fullmatch("[0-9]{1,15}", txn) or not re.fullmatch("[0-9]{4}", response + status)):
            raise ValueError("invalid_notification")
        if response == status == "00" and int(txn) > 0:
            state = "paid"
        elif status in {"04", "07"} or response in {"00", "07"}:
            state = "review"
        else:
            state = {"24": "cancelled", "11": "expired"}.get(response, "failed")
        return Notice(ref, txn, int(amount) // 100, data.get("vnp_CurrCode", "VND"), state)

    def _request(self, order, command, request_id, extra):
        # VNPAY signs an ordered pipe-separated sequence here, unlike the sorted checkout URL.
        fields = {"RequestId": request_id, "Version": "2.1.0", "Command": command, "TmnCode": self.terminal,
                  **extra, "TransactionDate": local_time(order.created_at)}
        if command == "refund":
            fields["CreateBy"] = "SenpaiAI"
        fields.update(CreateDate=local_time(utc_now()), IpAddr=self.server_ip, OrderInfo="SenpaiAI TEST " + order.code)
        payload = {"vnp_" + k: v for k, v in fields.items()}
        payload["vnp_SecureHash"] = digest(self.key, "|".join(fields.values()))
        names = ("ResponseId", "Command", "ResponseCode", "Message", "TmnCode", "TxnRef", "Amount",
                 "BankCode", "PayDate", "TransactionNo", "TransactionType", "TransactionStatus", "OrderInfo")
        if command == "querydr":
            names += ("PromotionCode", "PromotionAmount")
        try:
            with httpx.Client(timeout=5, trust_env=False) as client:
                response = client.post(self.api_url, json=payload)
                response.raise_for_status()
                if len(response.content) > 16384:
                    raise ValueError()
                result = response.json()
            signed = "|".join(str(result.get("vnp_" + name, "")) for name in names)
            verify_digest(digest(self.key, signed), result["vnp_SecureHash"])
            if (result["vnp_Command"] != command or result["vnp_TmnCode"] != self.terminal
                    or result["vnp_TxnRef"] != order.code or result["vnp_ResponseCode"] != "00"
                    or result["vnp_TransactionType"] != extra.get("TransactionType", "01")
                    or int(result["vnp_Amount"]) != int(extra.get("Amount", order.amount * 100))):
                raise ValueError()
            return result["vnp_TransactionStatus"]
        except (httpx.HTTPError, KeyError, TypeError, ValueError, AttributeError):
            raise GatewayUnavailable() from None

    def query(self, order):
        return self._request(order, "querydr", secrets.token_hex(16), {"TxnRef": order.code})

    def refund(self, order, transaction, refund):
        status = self._request(order, "refund", refund.id, {
            "TransactionType": "02" if refund.amount == order.amount else "03",
            "TxnRef": order.code, "Amount": str(refund.amount * 100), "TransactionNo": transaction,
        })
        return {"00": "succeeded", "09": "failed"}.get(status, "review")


def mode():
    return settings.payment_mode or ("mock" if settings.payment_provider == "mock" else "sandbox")


def provider_id():
    return "momo_live" if mode() == "live" else settings.payment_provider


def gateway(provider):
    if provider != provider_id() or (mode() == "live" and settings.payment_provider != "momo"):
        raise GatewayUnavailable()
    if provider in ("momo", "momo_live"):
        from .momo_gateway import MoMo
        return MoMo()
    if not settings.payment_sandbox:
        raise GatewayUnavailable()
    if provider == "mock" and mode() == "mock":
        return MockGateway()
    if provider == "vnpay" and mode() == "sandbox":
        return VnPaySandbox()
    raise GatewayUnavailable()


def status():
    try:
        adapter = gateway(provider_id())
        if mode() == "live":
            from .sales_records import publication, ready
            if not ready(publication()):
                return "disabled"
            from .momo_gateway import healthy
            if not healthy(adapter):
                return "disabled"
        return mode()
    except GatewayUnavailable:
        return "disabled"


def display(db=None):
    from .payment_controls import current
    row = current(db) if db is not None else None
    state = "disabled" if row and row.paused else status()
    return {"sandbox": mode() != "live", "payment_mode": state, "payment_provider": settings.payment_provider,
            "configured_mode": mode(), "payment_paused": bool(row and row.paused)}


def check_settings():
    try:
        # The reconciliation worker performs the read-only health query.
        # Keep billing closed until it succeeds without delaying API startup.
        gateway(provider_id())
    except GatewayUnavailable:
        logger.warning("Payments disabled. Verify provider credentials and environment settings.")
