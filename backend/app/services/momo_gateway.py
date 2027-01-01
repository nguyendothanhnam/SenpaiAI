"""MoMo Wallet captureWallet, developer docs v3 and gateway API v2. See docs/momo-adapter.md."""
import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import time
from urllib.parse import urlsplit

import httpx

from ..core.config import settings
from .payment_gateways import GatewayUnavailable, Notice

TEST = "https://test-payment.momo.vn"
LIVE = "https://payment.momo.vn"
CREATE = ("accessKey amount extraData ipnUrl orderId orderInfo partnerCode redirectUrl "
          "requestId requestType").split()
IPN = ("accessKey amount extraData message orderId orderInfo orderType partnerCode payType "
       "requestId responseTime resultCode transId").split()
QUERY = "accessKey orderId partnerCode requestId".split()
REFUND = "accessKey amount description orderId partnerCode requestId transId".split()
FAILED = {1001, 1002, 1004, 1007, 1026, 4001, 4002, 4100}
health = {}


def contains_credentials(value):
    return any(item and item in value for item in
               (settings.momo_partner_code, os.getenv("MOMO_ACCESS_KEY"), os.getenv("MOMO_SECRET_KEY")))


def order_fields(code):
    return {
        "requestId": "pay-" + code,
        "orderInfo": "Thanh toán gói AI " + code,
        "extraData": base64.b64encode(json.dumps({"code": code}, separators=(",", ":")).encode()).decode(),
    }


def matches_order(fields, code, modern):
    expected = order_fields(code) if modern else {"requestId": code, "orderInfo": code, "extraData": ""}
    return all(fields.get(name) == value for name, value in expected.items())


def healthy(adapter):
    return health.get(adapter.identity(), 0) > time.monotonic()



def public_url(value, path):
    url = urlsplit(value)
    host = url.hostname or ""
    if (url.scheme != "https" or url.netloc != host or "." not in host or url.path != path
            or url.query or url.fragment or host.endswith((".local", ".internal", ".localhost"))
            or not re.fullmatch(r"[a-z0-9.-]+[.][a-z]{2,}", host)):
        raise ValueError()


def check_callback_network():
    # Outside request handling: a live health pass expires after five minutes.
    for endpoint in (settings.momo_ipn_url, settings.momo_redirect_url):
        try:
            addresses = socket.getaddrinfo(urlsplit(endpoint).hostname, 443, type=socket.SOCK_STREAM)
            if not addresses or any(not ipaddress.ip_address(info[4][0]).is_global for info in addresses):
                raise ValueError()
        except (OSError, ValueError, UnicodeError):
            raise GatewayUnavailable() from None


def unique_fields(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError()
    return dict(pairs)


def integer(fields, key):
    value = fields[key]
    if type(value) is not int or not 0 <= value < 2**63:
        raise ValueError()
    return value


def result_state(code):
    # MoMo result-code table treats 9000 as success for one-step payments only.
    if code in (0, 9000):
        return "paid"
    if code in (1006, 1017):
        return "cancelled"
    if code in FAILED or code == 1003:
        return "failed"
    if code == 1005:
        return "expired"
    if code in (1000, 7000, 7002):
        return "pending"
    return "review"


class MoMo:
    def __init__(self):
        self.live = settings.payment_mode == "live"
        self.host = settings.momo_live_api if self.live else settings.momo_sandbox_api
        self.partner = os.environ.get("MOMO_PARTNER_CODE", "")
        self.access = os.getenv("MOMO_ACCESS_KEY", "")
        self.secret = os.getenv("MOMO_SECRET_KEY", "").encode()
        try:
            if any(contains_credentials(value) for value in (
                    settings.momo_ipn_url, settings.momo_redirect_url, settings.momo_health_order_id)):
                raise ValueError()
            public_url(settings.momo_redirect_url, "/api/payments/momo/return")
            public_url(settings.momo_ipn_url, "/api/payments/momo/ipn")
            self.ips = {str(ipaddress.ip_address(ip.strip())) for ip in settings.momo_ipn_ips.split(",") if ip.strip()}
            if (settings.momo_sandbox_api != TEST or settings.momo_live_api != LIVE
                    or settings.momo_request_type != "captureWallet"
                    or not self.access.strip() or not self.secret.strip() or not re.fullmatch("[a-zA-Z0-9_-]{1,100}", self.partner)
                    or settings.payment_provider != "momo" or settings.payment_sandbox == self.live
                    or settings.payment_mode not in ("sandbox", "live")
                    or self.access.strip() != self.access or self.secret.strip() != self.secret
                    or not self.access.isascii() or not self.secret.isascii()
                    or not self.access.isprintable() or not self.secret.decode().isprintable()
                    or "&" in self.access or "=" in self.access):
                raise ValueError()
            if self.live:
                if (not settings.payment_live_enabled
                        or any(urlsplit(url).hostname not in settings.allowed_hosts
                               for url in (settings.momo_ipn_url, settings.momo_redirect_url))
                        or settings.app_environment != "production"
                        or settings.momo_redirect_url.startswith(("https://localhost.", "https://127."))
                        or settings.momo_ipn_url.startswith(("https://localhost.", "https://127."))
                        or any(mark in value.lower() for value in (self.partner, self.access, self.secret.decode())
                               for mark in ("test", "sandbox", "example", "fixture", "changeme"))
                        or len({self.partner, self.secret.decode(), self.access}) != 3
                        or len(settings.momo_health_order_id) > 200
                        or not re.fullmatch(r"[A-Za-z0-9]+(?:[._-]+[A-Za-z0-9]+)*", settings.momo_health_order_id)):
                    raise ValueError()
        except ValueError:
            raise GatewayUnavailable() from None
        self.failed = self.calls = 0

    def sign(self, fields, names):
        source = {**fields, "accessKey": self.access}
        raw = "&".join(f"{name}={source[name]}" for name in names)
        return hmac.new(self.secret, raw.encode("utf8"), hashlib.sha256).hexdigest()

    def post(self, action, order_id, request_id, keys, **values):
        data = dict(partnerCode=self.partner, orderId=order_id, requestId=request_id, lang="vi", **values)
        data["signature"] = self.sign(data, keys)
        # All attempts of a single operation reuse the exact same requestId and body.
        for attempt in range(2):
            self.calls += 1
            try:
                deadline = time.monotonic() + 35
                with httpx.Client(timeout=32, trust_env=False, follow_redirects=False) as client:
                    with client.stream("POST", self.host + "/v2/gateway/api/" + action, json=data) as reply:
                        reply.raise_for_status()
                        body = bytearray()
                        for chunk in reply.iter_bytes(16384):
                            if time.monotonic() > deadline or len(body) + len(chunk) > 65536:
                                raise ValueError()
                            body.extend(chunk)
                result = json.loads(body, object_pairs_hook=unique_fields)
                if (not isinstance(result, dict) or result["partnerCode"] != self.partner
                        or result["requestId"] != request_id or result["orderId"] != order_id):
                    raise ValueError()
                integer(result, "resultCode")
                if any(field in result for field in ("accessKey", "secretKey", "cardNumber", "cardInfo")):
                    raise ValueError()
                if abs(integer(result, "responseTime") - int(time.time()*1000)) > 300_000:
                    raise ValueError()
                if action == "create" and "signature" in result:
                    # Official create response template and example disagree. Do not guess.
                    raise ValueError()
                return result
            except (httpx.HTTPError, ValueError, TypeError, KeyError, RecursionError) as error:
                self.failed += 1
                transient = isinstance(error, httpx.TransportError) or (
                    isinstance(error, httpx.HTTPStatusError) and error.response.status_code >= 500)
                if not transient or attempt:
                    break
                time.sleep(0.5 + secrets.randbelow(500)/1000)
        raise GatewayUnavailable() from None

    def identity(self):
        values = [self.partner, self.access, self.secret.decode(), self.host, settings.momo_health_order_id,
                  settings.momo_ipn_url, settings.momo_redirect_url]
        return hashlib.sha256(json.dumps(values, separators=(",", ":")).encode()).digest()

    def healthcheck(self):
        # A known settled order proves the credential works against the production merchant.
        if not self.live:
            return
        key = self.identity()
        if health.get(key, 0) > time.monotonic():
            return
        check_callback_network()
        result = self.post("query", settings.momo_health_order_id, secrets.token_hex(16), QUERY)
        if (result["resultCode"] != 0 or type(result.get("transId")) is not int or result["transId"] <= 0
                or type(result.get("amount")) is not int or result["amount"] <= 0):
            raise GatewayUnavailable()
        health[key] = time.monotonic() + 300

    def checkout(self, order, ip):
        self.healthcheck()
        if not 1000 <= order.amount <= min(50_000_000, settings.payment_limit_vnd) or order.currency != "VND":
            raise GatewayUnavailable()
        meta = order_fields(order.code)
        response = self.post("create", order.code, meta.pop("requestId"), CREATE, amount=order.amount,
                             **meta, requestType=settings.momo_request_type,
                             redirectUrl=settings.momo_redirect_url, ipnUrl=settings.momo_ipn_url, autoCapture=True)
        if response["resultCode"] != 0:
            self.failed += 1
            state = result_state(response["resultCode"])
            if state in ("expired", "cancelled", "failed", "pending"):
                raise GatewayUnavailable("wallet_" + state)
            raise GatewayUnavailable()
        if (response.get("currency", "VND") != "VND"
                or type(response.get("amount")) is not int
                or response["amount"] != order.amount):
            self.failed += 1
            raise GatewayUnavailable()
        from .momo_session import wallet_fields
        try:
            return wallet_fields(self, response)
        except GatewayUnavailable:
            self.failed += 1
            raise

    def verify(self, fields):
        if (not isinstance(fields, dict) or any(isinstance(fields.get(name), (list, dict)) for name in IPN)
                or any(not isinstance(fields.get(name), str) for name in
                       ("orderType", "payType", "message", "orderId", "orderInfo", "partnerCode", "requestId", "extraData"))):
            raise ValueError()
        if any(name in fields for name in ("accessKey", "secretKey", "cardNumber", "cardInfo")):
            raise ValueError()
        supplied = fields["signature"]
        if (not isinstance(supplied, str) or not re.fullmatch("[a-fA-F0-9]{64}", supplied)
                or not hmac.compare_digest(self.sign(fields, IPN), supplied.lower())):
            raise ValueError()
        code = fields["orderId"]
        if (not isinstance(code, str) or not re.fullmatch("[a-f0-9]{32}", code)
                or fields["partnerCode"] != self.partner
                or not any(matches_order(fields, code, modern) for modern in (False, True))
                or fields["orderType"] != "momo_wallet" or fields.get("currency", "VND") != "VND"):
            raise ValueError()
        result = result_state(integer(fields, "resultCode"))
        txn = integer(fields, "transId")
        integer(fields, "responseTime")
        if result == "paid" and not txn:
            raise ValueError()
        return Notice(code, str(txn), integer(fields, "amount"), "VND", result)

    def query(self, order):
        report = self.post("query", order.code, secrets.token_hex(16), QUERY)
        # Only this authenticated, correlated TLS response may settle a missed IPN.
        report["_verified_query"] = order.code
        if report.get("currency", "VND") != "VND":
            raise GatewayUnavailable()
        return report

    def refund(self, order, transaction, refund):
        self.healthcheck()
        if not 1000 <= refund.amount <= 50_000_000 or not transaction.isdecimal():
            return "failed"
        result = self.post("refund", refund.id, refund.id, REFUND, transId=int(transaction),
                           amount=refund.amount, description="Hoàn tiền đơn " + order.code)
        if (type(result.get("amount")) is not int or result["amount"] != refund.amount
                or result.get("currency", "VND") != "VND"):
            self.failed += 1
            return "review"
        if result["resultCode"] == 0 and type(result.get("transId")) is int and 0 < result["transId"] < 2**63:
            return "succeeded"
        self.failed += 1
        return "failed" if result["resultCode"] in {1080, 1088} else "review"
