"""Best-effort queue, daily aggregation, and age-based maintenance."""

import logging
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from queue import Empty, Full, Queue
from threading import Event, Thread
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..core.config import settings
from ..models.database import AiQuotaEntry, AiUsageDaily, AiUsageEvent, User
from .ai_gateway import ai_scope, gateway
from ..models.database import AuthAttemptWindow

logger = logging.getLogger(__name__)
DETAIL_DAYS = 90
DAILY_DAYS = 730
DAILY_KEY = ("day", "owner_key", "feature", "provider", "model")
TOTALS = ("input_tokens", "output_tokens", "calls", "failures", "timeouts", "estimates",
          "estimated_cost_microusd", "priced_calls", "cache_hits")


def local_day(when=None):
    return (when or datetime.now(timezone.utc)).astimezone(ZoneInfo(settings.app_timezone)).date()


def dialect_insert(db, model):
    return (sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert)(model)


def _utc(value):
    return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value


def persist(db, record):
    event = dict(record)
    owner_created_at = event.pop("owner_created_at", None)
    user_id = event["user_id"]
    if user_id is not None:
        if db.get_bind().dialect.name == "sqlite":
            db.connection().exec_driver_sql("BEGIN IMMEDIATE")
        owner = db.execute(select(User.id, User.created_at).where(User.id == user_id)
                           .with_for_update(read=True, key_share=True)).first()
        if owner is None or (owner_created_at and _utc(owner.created_at) != _utc(owner_created_at)):
            return
    event["day"] = local_day(event["started_at"])
    # A delayed writer must honor the same date cutoffs as cleanup.
    today = local_day()
    if event["day"] < today - timedelta(days=DAILY_DAYS):
        return
    if event["day"] >= today - timedelta(days=DETAIL_DAYS):
        db.add(AiUsageEvent(**event))
    aggregates = {key: event[key] for key in ("day", "feature", "provider", "model", "user_id", "input_tokens", "output_tokens")}
    aggregates.update(owner_key=user_id or 0, calls=1, failures=int(event["outcome"] != "success"),
                      timeouts=int(event["outcome"] == "timeout"), estimates=int(event["estimated"]))
    estimate = event.get("estimated_cost_microusd")
    aggregates.update(estimated_cost_microusd=estimate or 0, priced_calls=int(estimate is not None),
                      cache_hits=int(event.get("cache_hit", False)))
    insert = dialect_insert(db, AiUsageDaily).values(**aggregates)
    db.execute(insert.on_conflict_do_update(index_elements=DAILY_KEY,
               set_={key: getattr(AiUsageDaily, key) + getattr(insert.excluded, key) for key in TOTALS}))
    db.commit()


def prune(db, today=None, *, batch=2000):
    today = today or local_day()
    details = select(AiUsageEvent.id).where(AiUsageEvent.day < today - timedelta(days=DETAIL_DAYS)) \
        .order_by(AiUsageEvent.day, AiUsageEvent.started_at).limit(batch)
    detail_count = db.execute(delete(AiUsageEvent).where(AiUsageEvent.id.in_(details))).rowcount
    daily_keys = tuple_(*(getattr(AiUsageDaily, field) for field in DAILY_KEY))
    daily = select(*(getattr(AiUsageDaily, field) for field in DAILY_KEY)).where(
        AiUsageDaily.day < today - timedelta(days=DAILY_DAYS)).order_by(AiUsageDaily.day).limit(batch)
    daily_count = db.execute(delete(AiUsageDaily).where(daily_keys.in_(daily))).rowcount
    quota_ids = select(AiQuotaEntry.id).where(AiQuotaEntry.kind != "epoch",
        AiQuotaEntry.day < today - timedelta(days=62)).order_by(AiQuotaEntry.day).limit(batch)
    db.execute(delete(AiQuotaEntry).where(AiQuotaEntry.id.in_(quota_ids)))
    expired_windows = (
        select(AuthAttemptWindow.subject).where(AuthAttemptWindow.minute < int(time.time()) // 60 - 60)
        .order_by(AuthAttemptWindow.minute).limit(batch)
    )
    db.execute(delete(AuthAttemptWindow).where(AuthAttemptWindow.subject.in_(expired_windows)))
    db.commit()
    return detail_count, daily_count


class UsageWorker:
    def __init__(self, session_factory, *, maintain=False):
        self.session_factory = session_factory
        self.maintain = maintain
        self.queue = Queue(maxsize=4096)
        self.stopping = Event()
        self.thread = Thread(target=self.run, name="ai-usage-writer", daemon=True)
        self.last_drop = 0.0

    def submit(self, record):
        try:
            self.queue.put_nowait(record)
        except Full:
            now = time.monotonic()
            if now - self.last_drop >= 60:
                self.last_drop = now
                logger.warning("ai_usage_queue_full")

    def run(self):
        next_cleanup = time.monotonic()
        while not self.stopping.is_set() or not self.queue.empty():
            if self.maintain and not self.stopping.is_set() and time.monotonic() >= next_cleanup:
                next_cleanup = time.monotonic() + 3600
                try:
                    for _ in range(10):
                        with self.session_factory() as db:
                            if max(prune(db)) < 2000:
                                break
                except Exception:
                    logger.warning("ai_usage_cleanup_failed")
            try:
                record = self.queue.get(timeout=0.25)
            except Empty:
                continue
            try:
                with self.session_factory() as db:
                    persist(db, record)
            except Exception:
                logger.warning("ai_usage_write_failed")
            finally:
                self.queue.task_done()

    def __enter__(self):
        self.previous_sink = gateway.sink
        try:
            self.thread.start()
        except RuntimeError:
            logger.warning("ai_usage_worker_unavailable")
        else:
            gateway.sink = self.submit
        return self

    def __exit__(self, *args):
        gateway.sink = self.previous_sink
        self.stopping.set()
        if self.thread.ident is not None:
            self.thread.join(timeout=5)
        if self.thread.is_alive():
            logger.warning("ai_usage_shutdown_pending")


@contextmanager
def system_usage(feature):
    """Explicit entry point for worker processes and operator commands."""
    from ..core.database import SessionLocal
    with ai_scope(feature, system=True):
        if gateway.sink is not None:
            yield
        else:
            from .ai_quota import sessions
            previous = gateway.quota_factory
            gateway.quota_factory = sessions()
            with UsageWorker(SessionLocal):
                try:
                    yield
                finally:
                    gateway.quota_factory = previous
