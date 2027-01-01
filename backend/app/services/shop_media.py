"""Use the avatar decoder limits, retaining landscape aspect ratios."""
import asyncio
import base64
import hashlib
import logging
import re
import secrets
import time
from io import BytesIO

from fastapi import HTTPException, Request
from PIL import Image, ImageOps
from sqlalchemy import select

from ..core.config import settings
from ..models.database import ShopUploadQuota
from . import avatar_media as avatar

MAX_BYTES = avatar.MAX_BYTES
MAX_BODY = 4 * ((MAX_BYTES + 2) // 3) + 32_768
KEY = re.compile(r"[a-f0-9]{32}")
logger = logging.getLogger(__name__)


def reserve(admin):
    # The editor dependency already holds the cross-worker administrative lock.
    db, uid = admin.db, admin.actor
    quota = db.scalar(select(ShopUploadQuota).where(ShopUploadQuota.admin_id == uid).with_for_update())
    now = int(time.time())
    if not quota:
        quota = ShopUploadQuota(admin_id=uid, started=now, attempts=0)
        db.add(quota)
    if now - quota.started >= 900:
        quota.started, quota.attempts = now, 0
    if quota.attempts >= 30:
        raise HTTPException(429, "shop_upload_limit", headers={"Retry-After": str(quota.started + 900 - now)})
    quota.attempts += 1
    db.commit()


async def bounded(request: Request, limit: int):
    size = request.headers.get("content-length")
    if size and (not size.isdecimal() or len(size) > 15 or int(size) > limit):
        raise HTTPException(413, "shop_file_large")
    body = bytearray()
    try:
        async with asyncio.timeout(30):
            async for chunk in request.stream():
                if len(body) + len(chunk) > limit:
                    raise HTTPException(413, "shop_file_large")
                body.extend(chunk)
    except TimeoutError as error:
        raise HTTPException(408, "shop_upload_timeout") from error
    return bytes(body)


def sanitize(raw: bytes):
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "shop_file_large")
    try:
        with avatar.upload_slot():
            with Image.open(BytesIO(raw), formats=avatar.FORMATS) as source:
                width, height = source.size
                if width * height > avatar.MAX_PIXELS or max(width, height) > avatar.MAX_DIMENSION:
                    raise HTTPException(422, "shop_dimensions")
                if getattr(source, "is_animated", False):
                    raise HTTPException(422, "shop_invalid_image")
                source.verify()
            with Image.open(BytesIO(raw), formats=avatar.FORMATS) as source:
                image = ImageOps.exif_transpose(source)
                image.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
                mode = "RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB"
                with Image.new(mode, image.size) as clean:
                    clean.paste(image.convert(mode))
                    output = BytesIO()
                    clean.save(output, "WEBP", quality=82, method=4)
                    return output.getvalue()
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(422, "shop_dimensions") from exc
    except (OSError, ValueError, SyntaxError, OverflowError, EOFError) as exc:
        raise HTTPException(422, "shop_invalid_image") from exc


def preview(raw):
    image = sanitize(raw)
    return {"digest": hashlib.sha256(image).hexdigest(), "image": base64.b64encode(image).decode("ascii")}


def decode(encoded, digest):
    try:
        image = sanitize(base64.b64decode(encoded, validate=True))
    except ValueError as exc:
        raise HTTPException(422, "shop_invalid_image") from exc
    if hashlib.sha256(image).hexdigest() != digest:
        raise HTTPException(422, "shop_preview_required")
    return image


def path(key):
    if not KEY.fullmatch(key):
        raise HTTPException(404, "shop_image_missing")
    return settings.shop_media_dir / (key + ".webp")


def store(data):
    key = secrets.token_hex(16)
    file = path(key)
    try:
        file.parent.mkdir(parents=True, exist_ok=True)
        with file.open("xb") as stream:
            stream.write(data)
    except OSError as exc:
        if not isinstance(exc, FileExistsError):
            remove(key)
        raise HTTPException(503, "shop_storage") from exc
    return key


def remove(key):
    try:
        path(key).unlink(missing_ok=True)
    except OSError:
        logger.error("Shop image removal failed")
        raise HTTPException(503, "shop_storage") from None
