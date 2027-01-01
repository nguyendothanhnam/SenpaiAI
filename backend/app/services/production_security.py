"""Build the browser boundary from deployment settings. No credentials in diagnostics."""
import logging
import re
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

log = logging.getLogger(__name__)


def domain(host):
    return bool(isinstance(host, str) and len(host) <= 253 and
                re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host)
                and not host.endswith((".local", ".localhost", ".internal", ".invalid", ".test", ".example"))
                and host not in {"example.com", "example.net", "example.org"})


def hardened(settings):
    return settings.app_environment == "production"


def browser_boundary(settings):
    if not hardened(settings):
        extra = {f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (3000, 5173)}
        return sorted(set(settings.allowed_origins) | extra), settings.allowed_hosts
    hosts = settings.allowed_hosts
    origins = settings.allowed_origins
    if (not hosts or not origins or not all(domain(item) for item in hosts)
            or not all(isinstance(url, str) and url.startswith("https://") and domain(url[8:]) for url in origins)):
        log.warning("Production requires explicit public HTTPS origins and exact host names")
        raise RuntimeError("invalid_production_domains")
    return sorted(set(origins)), sorted(set(hosts))


def validate(settings):
    if not hardened(settings):
        if settings.debug or "change-in-production" in settings.secret_key.lower():
            log.warning("Development security settings in use. Check DEBUG and SECRET_KEY before release.")
        return
    browser_boundary(settings)
    faults = []
    key = settings.secret_key.strip()
    if (len(key.encode()) < 32 or len(set(key)) < 10 or
            any(marker in key.lower() for marker in ("change-me","change-in-production","changeme","your-secret-key"))):
        faults.append("SECRET_KEY")
    try:
        db = make_url(settings.database_url)
    except (ValueError, TypeError, ArgumentError):
        log.warning("Invalid production database configuration")
        raise RuntimeError("unsafe_database_configuration") from None
    if db.drivername.startswith("postgres") and (db.password or "").strip().lower() in {
            "12345678", "senpai", "admin", "default",
            "123456", "senpai123", "password", "postgres", "changeme", "example"}:
        faults.append("DATABASE_URL")
    if settings.debug:
        faults.append("DEBUG")
    uploads = []
    for directory in (settings.avatar_media_dir, settings.shop_media_dir, settings.listening_media_dir):
        path = Path(directory)
        if not path.is_absolute() or path.resolve() == Path(path.anchor):
            faults.append("media_directory")
            continue
        root = path.resolve()
        if (root in Path(__file__).resolve().parents or any(
                root == other or root in other.parents or other in root.parents for other in uploads)):
            faults.append("media_directory")
        uploads.append(root)
    if not 2 <= settings.access_token_expire_minutes <= 30 or not 1 <= settings.refresh_token_expire_days <= 14:
        faults.append("session_ttl")
    if settings.payment_provider == "momo" and settings.payment_mode == "live":
        for value in (settings.momo_ipn_url, settings.momo_redirect_url):
            try:
                host = urlsplit(value).hostname
            except ValueError:
                host = None
            if host not in settings.allowed_hosts:
                faults.append("momo_callback_host")
                break
    if faults:
        log.warning("Unsafe production settings: %s", ", ".join(faults))
        raise RuntimeError("unsafe_production_configuration")


class SecurityHeaders:
    """Set headers on HTML, API and streamed responses without buffering bodies."""

    def __init__(self, app, production):
        self.app, self.production = app, production

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def protect(message):
            if message["type"] == "http.response.start":
                from starlette.datastructures import MutableHeaders
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("Referrer-Policy", "no-referrer")
                headers.setdefault("Permissions-Policy", "geolocation=(), camera=(), microphone=()")
                if self.production:
                    headers.setdefault("Strict-Transport-Security", "max-age=31536000")
                    headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
                if scope["path"].startswith(("/api/payments", "/payments", "/api/admin/", "/admin/", "/api/auth", "/auth")):
                    headers["Cache-Control"] = "private, no-store"
            await send(message)
        await self.app(scope, receive, protect)
