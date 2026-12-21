"""Validate avatar uploads and manage their private, replaceable WebP files."""

import asyncio
import base64
import logging
import os
import re
from contextlib import contextmanager, suppress
from datetime import datetime, timedelta, timezone
from io import BytesIO
from threading import BoundedSemaphore
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image, ImageOps
from sqlalchemy import delete, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..core.config import settings
from ..core.database import SessionLocal
from ..models.database import AvatarMedia, User
from ..models.schemas import UserAvatar

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 16_000_000
MAX_DIMENSION = 6000
MAX_ZOOM = 3
AVATAR_SIZE = 256
ATTEMPTS = 5
WINDOW_SECONDS = 15 * 60
FORMATS = ("JPEG", "PNG", "WEBP")
KEY = re.compile(r"[0-9a-f]{32}")
logger = logging.getLogger(__name__)
upload_slots = BoundedSemaphore(4)


@contextmanager
def upload_slot():
    if not upload_slots.acquire(blocking=False):
        raise HTTPException(503, detail="avatar_save_unavailable", headers={"Retry-After": "2"})
    try:
        yield
    finally:
        upload_slots.release()


def upload_policy():
    return {
        "enabled": settings.avatar_uploads_enabled,
        "max_bytes": MAX_BYTES,
        "max_pixels": MAX_PIXELS,
        "max_dimension": MAX_DIMENSION,
        "max_zoom": MAX_ZOOM,
    }


def sanitize(data: bytes | bytearray, x: float, y: float, zoom: float) -> bytes:
    try:
        with Image.open(BytesIO(data), formats=FORMATS) as image:
            width, height = image.size
            if max(width, height) > MAX_DIMENSION or width * height > MAX_PIXELS:
                raise HTTPException(422, detail="avatar_image_dimensions")
            if getattr(image, "is_animated", False):
                raise HTTPException(422, detail="avatar_image_format")
            image.verify()
        with Image.open(BytesIO(data), formats=FORMATS) as image:
            oriented = ImageOps.exif_transpose(image)
            width, height = oriented.size
            size = max(1, round(min(width, height) / zoom))
            left = round((width - size) * x)
            top = round((height - size) * y)
            mode = "RGBA" if "A" in oriented.getbands() or "transparency" in oriented.info else "RGB"
            region = oriented.crop((left, top, left + size, top + size))
            resized = region.convert(mode).resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)
            with Image.new(mode, resized.size) as clean:
                clean.paste(resized)
                output = BytesIO()
                clean.save(output, "WEBP", quality=82, method=4)
                return output.getvalue()
    except Image.DecompressionBombError as error:
        raise HTTPException(422, detail="avatar_image_dimensions") from error
    except (OSError, ValueError, SyntaxError, OverflowError) as error:
        raise HTTPException(422, detail="avatar_image_format") from error


def lock_owner(db: Session, user_id: int, *, allow_fk_references: bool = False) -> User:
    if db.get_bind().dialect.name == "sqlite":
        # SQLite has no row-level SELECT FOR UPDATE. Take its write lock before
        # reading the state, without changing the general profile timestamp.
        db.execute(
            update(User)
            .where(User.id == user_id)
            .values(avatar_upload_key=User.avatar_upload_key, updated_at=User.updated_at)
            .execution_options(synchronize_session=False)
        )
    user = db.scalar(
        select(User).where(User.id == user_id).with_for_update(key_share=allow_fk_references).execution_options(populate_existing=True)
    )
    if user is None:
        raise HTTPException(404, detail="User not found")
    return user


def reserve_attempt(db: Session, user_id: int):
    if not settings.avatar_uploads_enabled:
        raise HTTPException(403, detail="avatar_upload_disabled")
    user = lock_owner(db, user_id)
    now = int(datetime.now(timezone.utc).timestamp())
    start = user.avatar_upload_window_at
    attempts = user.avatar_upload_attempts or 0
    if start is None or now >= start + WINDOW_SECONDS:
        start, attempts = now, 0
    elif attempts >= ATTEMPTS:
        db.rollback()
        raise HTTPException(429, detail="avatar_upload_limit", headers={"Retry-After": str(start + WINDOW_SECONDS - now)})
    db.execute(
        update(User).where(User.id == user_id)
        .values(avatar_upload_window_at=start, avatar_upload_attempts=attempts + 1, updated_at=User.updated_at)
        .execution_options(synchronize_session=False)
    )
    db.commit()


def media_path(key: str):
    if not KEY.fullmatch(key):
        raise ValueError("Invalid avatar media key")
    return settings.avatar_media_dir / f"{key}.webp"


def read_avatar(key: str | None) -> bytes | None:
    if key is None:
        return None
    try:
        return media_path(key).read_bytes()
    except FileNotFoundError:
        return None


def avatar_export(image: bytes | None):
    if image is None:
        return None
    return {
        "filename": "avatar.webp",
        "media_type": "image/webp",
        "encoding": "base64",
        "content": base64.b64encode(image).decode("ascii"),
    }


def retire_avatar(db: Session, key: str | None):
    if key:
        db.execute(update(AvatarMedia).where(AvatarMedia.key == key).values(delete_after=datetime.now(timezone.utc)))


def remove_due(db: Session, key: str):
    try:
        result = db.execute(delete(AvatarMedia).where(
            AvatarMedia.key == key,
            AvatarMedia.delete_after <= datetime.now(timezone.utc),
        ))
        if result.rowcount:
            media_path(key).unlink(missing_ok=True)
        db.commit()
    except (OSError, SQLAlchemyError):
        db.rollback()
        logger.warning("Avatar file deletion will be retried", exc_info=True)


def save_choice(db: Session, user_id: int, kind: str, code=None, color=None) -> UserAvatar:
    user = lock_owner(db, user_id)
    old_key = user.avatar_upload_key
    if (user.avatar_type, user.avatar_code, user.avatar_color, old_key) != (kind, code, color, None):
        user.avatar_type = kind
        user.avatar_code = code
        user.avatar_color = color
        user.avatar_upload_key = None
        user.avatar_updated_at = datetime.now(timezone.utc)
        retire_avatar(db, old_key)
        db.flush()
        db.refresh(user, ["avatar_updated_at"])
    saved = UserAvatar.model_validate(user)
    db.commit()
    if old_key:
        remove_due(db, old_key)
    return saved


def save_upload(db: Session, user_id: int, image: bytes) -> UserAvatar:
    key = uuid4().hex
    path = media_path(key)
    # Record the staged file before writing it so interrupted requests can be reaped.
    db.add(AvatarMedia(key=key, delete_after=datetime.now(timezone.utc) + timedelta(hours=1)))
    db.commit()
    try:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open("xb") as file:
            file.write(image)
            file.flush()
            os.fsync(file.fileno())
        user = lock_owner(db, user_id)
        old_key = user.avatar_upload_key
        if user.avatar_type == "upload" and old_key and read_avatar(old_key) == image:
            key_to_remove = key
        else:
            candidate = db.scalar(select(AvatarMedia).where(AvatarMedia.key == key).with_for_update())
            if candidate is None or not path.is_file():
                raise HTTPException(503, detail="avatar_save_unavailable")
            candidate.delete_after = None
            user.avatar_type = "upload"
            user.avatar_code = user.avatar_color = None
            user.avatar_upload_key = key
            user.avatar_updated_at = datetime.now(timezone.utc)
            key_to_remove = old_key
        retire_avatar(db, key_to_remove)
        db.flush()
        db.refresh(user, ["avatar_updated_at"])
        saved = UserAvatar.model_validate(user)
        db.commit()
    except Exception as error:
        db.rollback()
        # A possibly committed upload must not be deleted by error recovery.
        db.execute(update(AvatarMedia).where(
            AvatarMedia.key == key, AvatarMedia.delete_after.is_not(None)
        ).values(delete_after=datetime.now(timezone.utc)))
        db.commit()
        remove_due(db, key)
        if isinstance(error, OSError):
            raise HTTPException(503, detail="avatar_save_unavailable") from error
        raise
    if key_to_remove:
        remove_due(db, key_to_remove)
    return saved


def _cleanup_batch():
    with SessionLocal() as db:
        keys = db.scalars(
            select(AvatarMedia.key).where(AvatarMedia.delete_after <= datetime.now(timezone.utc))
            .order_by(AvatarMedia.delete_after).limit(100)
        ).all()
        for key in keys:
            remove_due(db, key)


async def cleanup_loop():
    while True:
        try:
            await asyncio.to_thread(_cleanup_batch)
        except Exception:
            logger.exception("Avatar media cleanup failed")
        await asyncio.sleep(60)


async def stop_cleanup(task: asyncio.Task):
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task
