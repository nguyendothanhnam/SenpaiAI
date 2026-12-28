"""MoMo Wallet captureWallet, developer docs v3 and gateway API v2. See docs/momo-adapter.md."""
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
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
FAILED = {1001, 1002, 1003, 1004, 1007, 1026, 4001, 4002, 4100}
health = {}


def healthy(adapter):
    return health.get(adapter.identity(), 0) > time.monotonic()



def public_url(value, path):
    url = urlsplit(value)
    host = url.hostname or ""
    if (url.scheme != "https" or url.netloc != host or "." not in host or url.path != path
            or url.query or url.fragment or host.endswith((".local", ".internal", ".localhost"))
            or not re.fullmatch(r"[a-z0-9.-]+[.][a-z]{2,}", host)):
        raise ValueError()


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
    if code in FAILED:
        return "failed"
    if code == 1005:
        return "expired"
    if code in (1000, 7000, 7002):
        return "pending"
    return "review"


class MoMo:
    def __init__(self):
        self.live = settings.payment_mode == "live"
        self.host = LIVE if self.live else TEST
        self.partner = settings.momo_partner_code
        self.access = os.getenv("MOMO_ACCESS_KEY", "")
        self.secret = os.getenv("MOMO_SECRET_KEY", "").encode()
        try:
            public_url(settings.momo_redirect_url, "/api/payments/momo/return")
            public_url(settings.momo_ipn_url, "/api/payments/momo/ipn")
            self.ips = {str(ipaddress.ip_address(ip.strip())) for ip in settings.momo_ipn_ips.split(",") if ip.strip()}
            if (not self.access.strip() or not self.secret.strip() or not re.fullmatch("[a-zA-Z0-9_-]{1,100}", self.partner)
                    or settings.payment_provider != "momo" or settings.payment_sandbox == self.live
                    or settings.payment_mode not in ("sandbox", "live")
                    or self.access.strip() != self.access or self.secret.strip() != self.secret
                    or not self.access.isascii() or not self.secret.isascii()
                    or not self.access.isprintable() or not self.secret.decode().isprintable()
                    or "&" in self.access or "=" in self.access):
                raise ValueError()
            if self.live:
                if (not settings.payment_live_enabled or settings.app_environment != "production"
                        or settings.momo_redirect_url.startswith(("https://localhost.", "https://127."))
                        or settings.momo_ipn_url.startswith(("https://localhost.", "https://127."))
                        or any(mark in value.lower() for value in (self.partner, self.access, self.secret.decode())
                               for mark in ("test", "sandbox", "example", "fixture", "changeme"))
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
        return hashlib.sha256(self.secret + self.access.encode() + self.partner.encode()
                              + settings.momo_health_order_id.encode()).digest()

    def healthcheck(self):
        # A known settled order proves the credential works against the production merchant.
        if not self.live:
            return
        key = self.identity()
        if health.get(key, 0) > time.monotonic():
            return
        result = self.post("query", settings.momo_health_order_id, secrets.token_hex(16), QUERY)
        if (result["resultCode"] != 0 or type(result.get("transId")) is not int or result["transId"] <= 0
                or type(result.get("amount")) is not int or result["amount"] <= 0):
            raise GatewayUnavailable()
        health[key] = time.monotonic() + 300

    def checkout(self, order, ip):
        self.healthcheck()
        if not 1000 <= order.amount <= min(50_000_000, settings.payment_limit_vnd) or order.currency != "VND":
            raise GatewayUnavailable()
        response = self.post("create", order.code, order.code, CREATE, amount=order.amount,
                             orderInfo=order.code, requestType="captureWallet", extraData="",
                             redirectUrl=settings.momo_redirect_url, ipnUrl=settings.momo_ipn_url, autoCapture=True)
        url = response.get("payUrl")
        if (response["resultCode"] != 0 or response.get("currency","VND") != "VND"
                or type(response.get("amount")) is not int
                or response["amount"] != order.amount or not isinstance(url, str)
                or not url.startswith(self.host + "/v2/gateway/pay?") or "#" in url
                or any(ord(c) < 33 for c in url)):
            self.failed += 1
            raise GatewayUnavailable()
        return url

    def verify(self, fields):
        if (not isinstance(fields, dict) or any(isinstance(fields.get(name), (list, dict)) for name in IPN)
                or any(not isinstance(fields.get(name), str) for name in
                       ("orderType", "payType", "message", "orderId", "orderInfo", "partnerCode", "requestId", "extraData"))):
            raise ValueError()
        if "accessKey" in fields or "secretKey" in fields:
            raise ValueError()
        supplied = fields["signature"]
        if (not isinstance(supplied, str) or not re.fullmatch("[a-fA-F0-9]{64}", supplied)
                or not hmac.compare_digest(self.sign(fields, IPN), supplied.lower())):
            raise ValueError()
        code = fields["orderId"]
        if (not isinstance(code, str) or not re.fullmatch("[a-f0-9]{32}", code)
                or fields["partnerCode"] != self.partner or fields["orderInfo"] != code
                or fields["requestId"] != code or fields["extraData"] != ""
                or fields["orderType"] != "momo_wallet" or fields.get("currency", "VND") != "VND"):
            raise ValueError()
        result = result_state(integer(fields, "resultCode"))
        txn = integer(fields, "transId")
        integer(fields, "responseTime")
        if (result == "paid" and not txn) or integer(fields, "amount") > 50_000_000:
            raise ValueError()
        return Notice(code, str(txn), integer(fields, "amount"), "VND", result)

    def query(self, order):
        return self.post("query", order.code, secrets.token_hex(16), QUERY)

    def refund(self, order, transaction, refund):
        self.healthcheck()
        if refund.amount < 1000 or not transaction.isdecimal():
            return "failed"
        result = self.post("refund", refund.id, refund.id, REFUND, transId=int(transaction),
                           amount=refund.amount, description="Refund " + refund.id)
        if (type(result.get("amount")) is not int or result["amount"] != refund.amount
                or result.get("currency", "VND") != "VND"):
            self.failed += 1
            return "review"
        if result["resultCode"] == 0 and type(result.get("transId")) is int and result["transId"] > 0:
            return "succeeded"
        self.failed += 1
        return "failed" if result["resultCode"] in {1080, 1088} else "review"
