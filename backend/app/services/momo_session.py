"""Only store an encrypted, expiring order-scoped capability, never the provider response."""
import base64
import io
import json
from urllib.parse import unquote, urlsplit

import segno
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from PIL import Image

from .payment_gateways import GatewayUnavailable


def cipher(adapter, code):
    kdf = HKDF(algorithm=hashes.SHA256(), length=32, salt=code.encode(),
               info=b"senpaiai:wallet:1:" + adapter.host.encode() + b":" + adapter.partner.encode())
    return Fernet(base64.urlsafe_b64encode(kdf.derive(adapter.secret)))


def wallet_fields(adapter, response):
    from .momo_gateway import contains_credentials
    result = {}
    for name in ("payUrl", "deeplink", "qrCodeUrl"):
        value = response.get(name)
        if not value:
            continue
        if not isinstance(value, str) or not value.isprintable() or len(value.encode()) > 4096:
            raise GatewayUnavailable()
        decoded = unquote(unquote(value))
        if not decoded.isprintable():
            raise GatewayUnavailable()
        if contains_credentials(decoded) or any(key in decoded.lower() for key in
                                                ("secretkey=", "accesskey=", "partnercode=", "signature=")):
            raise GatewayUnavailable()
        if name == "payUrl" and (not value.startswith(adapter.host + "/v2/gateway/pay?")
                                 or "#" in value or any(c.isspace() for c in value)):
            raise GatewayUnavailable()
        if name == "deeplink":
            try:
                link = urlsplit(value)
            except ValueError:
                continue
            if link.scheme != "momo" or link.netloc != "app" or link.fragment or not link.query:
                continue
        if name == "qrCodeUrl" and len(value.encode()) > 2300:
            continue
        result[name] = value
    if "payUrl" not in result:
        raise GatewayUnavailable()
    return result


def seal(adapter, code, fields):
    data = json.dumps(fields, ensure_ascii=False).encode()
    return cipher(adapter, code).encrypt(data).decode("ascii")


def recover(adapter, code, token):
    try:
        data = json.loads(cipher(adapter, code).decrypt(token.encode()))
        return wallet_fields(adapter, data)
    except (InvalidToken, ValueError, TypeError, AttributeError):
        raise GatewayUnavailable() from None


def png(payload):
    # Encode exactly the UTF-8 bytes returned by MoMo. Never fetch a URL or log a payload.
    qr = segno.make_qr(payload.encode("utf-8"), mode="byte", error="M", boost_error=False)
    size = qr.symbol_size(scale=1, border=4)[0]
    raw = bytes(bit for row in qr.matrix_iter(scale=1, border=4) for bit in row)
    bitmap = Image.frombytes("L", (size, size), raw).point(lambda x: 0 if x else 255, mode="1")
    output = io.BytesIO()
    bitmap.resize((size*6, size*6), Image.Resampling.NEAREST).save(output, "PNG")
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")


def present(fields):
    payload = fields.get("qrCodeUrl")
    return {"redirect": fields["payUrl"], "deeplink": fields.get("deeplink"),
            "qr_png": png(payload) if payload else None}
