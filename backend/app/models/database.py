from sqlalchemy.orm import column_property
from sqlalchemy import select as sa_select
from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Date,
    Float,
    Numeric,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    BigInteger,
    JSON,
    Boolean,
    String,
    Text,
    Uuid,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy import event, text as sa_text
from sqlalchemy.sql import false, func, true
import uuid
from ..core.database import Base


class AiAdmin(Base):
    __tablename__ = "ai_admins"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class AiPlanVersion(Base):
    __tablename__ = "ai_plan_versions"

    plan_code = Column(String(32), primary_key=True)
    version = Column(Integer, primary_key=True)
    monthly_limit = Column(Integer)
    published_at = Column(DateTime(timezone=True), nullable=False)


class AiPlanAssignment(Base):
    __tablename__ = "ai_plan_assignments"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    plan_code = Column(String(32), nullable=False)
    assigned_at = Column(DateTime(timezone=True), nullable=False)


class AiTokenUsage(Base):
    __tablename__ = "ai_token_usage"
    __table_args__ = (Index("ix_ai_token_usage_user_period", "user_id", "period"),)

    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    period = Column(Date, nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=False)
    plan_code = Column(String(32), nullable=False)
    plan_version = Column(Integer, nullable=False)
    provider = Column(String(16), nullable=False)
    reserved_tokens = Column(Integer, nullable=False)
    input_tokens = Column(Integer)
    output_tokens = Column(Integer)
    charged_tokens = Column(BigInteger, nullable=False)
    status = Column(String(16), nullable=False)


class AiPackage(Base):
    __tablename__ = "ai_packages"

    code = Column(String(32), primary_key=True)
    name = Column(String(100), nullable=False)
    description = Column(String(1000), nullable=False)
    enabled = Column(Boolean, nullable=False)


class AiPackageVersion(Base):
    __tablename__ = "ai_package_versions"
    __table_args__ = (
        CheckConstraint("state IN ('draft', 'active', 'retired')", name="ck_ai_package_version_state"),
        Index("uq_ai_package_active", "package_code", unique=True,
              postgresql_where=sa_text("state = 'active'"), sqlite_where=sa_text("state = 'active'")),
        Index("ix_ai_package_due", "state", "effective_at"),
    )

    package_code = Column(String(32), ForeignKey("ai_packages.code"), primary_key=True)
    number = Column(Integer, primary_key=True)
    state = Column(String(12), nullable=False)
    # Migration 0046 protects activated configuration. Only seed missing defaults once.
    initial_defaults = Column(JSON)

    @property
    def published_policy(self):
        return {**self.configuration, **self.initial_defaults} if self.initial_defaults else self.configuration

    configuration = Column(JSON, nullable=False)
    notes = Column(String(1000), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    effective_at = Column(DateTime(timezone=True))
    activated_at = Column(DateTime(timezone=True))
    withdrawn_at = Column(DateTime(timezone=True))
    price_vnd = Column(BigInteger, nullable=False, server_default="0")
    term_count = Column(Integer, nullable=False, server_default="1")
    term_unit = Column(String(8), nullable=False, server_default="month")
    display_name = Column(String(100), nullable=False, server_default="")
    benefits = Column(String(1000), nullable=False, server_default="")
    tier = Column(Integer, nullable=False, server_default="0")
    for_sale = Column(Boolean, nullable=False, server_default=false())
    offer_key = Column(String(64), unique=True)


class AiFreePolicySnapshot(Base):
    """Changed fields only, for accounts already using default v1 at initial seeding."""
    __tablename__ = "ai_free_policy_snapshots"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    previous = Column(JSON, nullable=False)


class AiPackageDefault(Base):
    __tablename__ = "ai_package_default"
    __table_args__ = (CheckConstraint("id = 1", name="ck_ai_package_default_singleton"),)

    id = Column(Integer, primary_key=True)
    package_code = Column(String(32), ForeignKey("ai_packages.code"), nullable=False)


class AiPackageAssignment(Base):
    __tablename__ = "ai_package_assignments"
    __table_args__ = (
        ForeignKeyConstraint(["package_code", "pinned_version"],
                             ["ai_package_versions.package_code", "ai_package_versions.number"]),
        Index("ix_ai_package_assignment_user_start", "user_id", "starts_at"),
        CheckConstraint("ends_at IS NULL OR ends_at > starts_at", name="ck_ai_package_assignment_dates"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    package_code = Column(String(32), ForeignKey("ai_packages.code"), nullable=False)
    pinned_version = Column(Integer)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True))
    assigned_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    source = Column(String(12), nullable=False, server_default="admin")

    reason = Column(String(500), nullable=False)


class AiOrder(Base):
    __tablename__ = "ai_orders"
    __table_args__ = (
        ForeignKeyConstraint(["package_code", "version"], ["ai_package_versions.package_code", "ai_package_versions.number"]),
        UniqueConstraint("user_id", "request_key"),
        CheckConstraint("amount >= 0 AND currency = 'VND'"),
        CheckConstraint("state IN ('created','pending','paid','failed','cancelled','expired','partially_refunded','refunded')"),
        Index("ix_ai_order_due", "state", "expires_at"),
        Index("ix_ai_order_owner", "user_id", "created_at"),
        Index("uq_ai_pending_plan", "user_id", "package_code", unique=True,
              postgresql_where=sa_text("state IN ('created','pending')"), sqlite_where=sa_text("state IN ('created','pending')")),
    )

    code = Column(String(32), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    request_key = Column(String(64))
    package_code = Column(String(32), nullable=False)
    version = Column(Integer, nullable=False)
    amount = Column(BigInteger, nullable=False)
    currency = Column(String(3), nullable=False, server_default="VND")
    provider = Column(String(12), nullable=False)
    sandbox = Column(Boolean, nullable=False, server_default=true())
    state = Column(String(24), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    paid_at = Column(DateTime(timezone=True))
    review = Column(String(40), index=True)


class OrderRecord(Base):
    """Immutable purchase terms and financial reference. Erase buyer separately."""
    __tablename__ = "order_records"

    order_code = Column(String(32), ForeignKey("ai_orders.code"), primary_key=True)
    policy_version = Column(String(80))
    accepted_at = Column(DateTime(timezone=True))
    language = Column(String(2))
    publication = Column(JSON)
    buyer = Column(JSON(none_as_null=True))
    receipt_number = Column(String(40), nullable=False, unique=True)
    review_after = Column(DateTime(timezone=True), index=True)
    support_key = Column(String(64))
    support_at = Column(DateTime(timezone=True))
    support_status = Column(String(24))


class PaymentCheck(Base):
    """Durable work queue. The short-lived wallet payload is encrypted."""
    __tablename__ = "payment_checks"
    order_code = Column(String(32), ForeignKey("ai_orders.code"), primary_key=True)
    next_check = Column(DateTime(timezone=True), nullable=False, index=True)
    checked_at = Column(DateTime(timezone=True))
    outcome = Column(String(32))
    gateway_amount = Column(BigInteger)
    issue = Column(String(40), index=True)
    checkout_until = Column(DateTime(timezone=True))
    wallet_session = Column(Text, nullable=True)
    observed_txn = Column(String(64))
    checkout_attempted = Column(Boolean, nullable=False, server_default=false())


class PaymentControl(Base):
    __tablename__ = "payment_controls"
    scope = Column(String(40), primary_key=True)
    paused = Column(Boolean, nullable=False, server_default=false())
    allowed = Column(JSON, nullable=False)
    version = Column(Integer, nullable=False)


class PaymentControlRequest(Base):
    __tablename__ = "payment_control_requests"
    actor_id = Column(Integer, primary_key=True)
    request_id = Column(String(36), primary_key=True)
    fingerprint = Column(String(64), nullable=False)
    version = Column(Integer, nullable=False)


class UnmatchedPayment(Base):
    __tablename__ = "unmatched_payments"
    provider = Column(String(12), primary_key=True)
    order_code = Column(String(32), primary_key=True)
    amount = Column(BigInteger, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class PaymentMetric(Base):
    __tablename__ = "payment_metrics"
    bucket = Column(String(60), primary_key=True)
    total = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, index=True)


class AiPayment(Base):
    __tablename__ = "ai_payments"
    __table_args__ = (UniqueConstraint("provider", "transaction_id"),)

    id = Column(Integer, primary_key=True)
    order_code = Column(String(32), ForeignKey("ai_orders.code"), nullable=False, index=True)
    provider = Column(String(12), nullable=False)
    transaction_id = Column(String(64), nullable=False)
    amount = Column(BigInteger, nullable=False)
    currency = Column(String(3), nullable=False)
    state = Column(String(24), nullable=False)
    signature_valid = Column(Boolean, nullable=False)
    summary = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class AiOrderEvent(Base):
    __tablename__ = "ai_order_events"

    id = Column(Integer, primary_key=True)
    order_code = Column(String(32), ForeignKey("ai_orders.code"), nullable=False, index=True)
    kind = Column(String(40), nullable=False)
    before = Column(String(24))
    after = Column(String(24), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class AiSubscription(Base):
    __tablename__ = "ai_subscriptions"
    __table_args__ = (
        ForeignKeyConstraint(["package_code", "version"], ["ai_package_versions.package_code", "ai_package_versions.number"]),
        Index("ix_ai_subscription_owner", "user_id", "starts_at"),
        Index("ix_ai_subscription_due", "state", "ends_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    package_code = Column(String(32), nullable=False)
    version = Column(Integer)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True))
    grace_until = Column(DateTime(timezone=True))
    state = Column(String(16), nullable=False)
    source = Column(String(12), nullable=False)
    order_code = Column(String(32), ForeignKey("ai_orders.code"), unique=True)
    renewed_from = Column(Integer, ForeignKey("ai_subscriptions.id"))
    assignment_id = Column(Integer, ForeignKey("ai_package_assignments.id", ondelete="SET NULL"), unique=True)


class AiRefund(Base):
    __tablename__ = "ai_refunds"
    __table_args__ = (CheckConstraint("amount > 0"),)

    id = Column(String(32), primary_key=True)
    order_code = Column(String(32), ForeignKey("ai_orders.code"), nullable=False, index=True)
    request_key = Column(String(64), nullable=False, unique=True)
    amount = Column(BigInteger, nullable=False)
    reason = Column(String(500), nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    state = Column(String(16), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    settled_at = Column(DateTime(timezone=True), index=True)


class AiOrderRequest(Base):
    __tablename__ = "ai_order_requests"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    request_key = Column(String(64), primary_key=True)
    order_code = Column(String(32), ForeignKey("ai_orders.code"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, index=True)

class AiPackageLimitOverride(Base):
    __tablename__ = "ai_package_limit_overrides"
    __table_args__ = (CheckConstraint("value > 0", name="ck_ai_package_override_positive"),)

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    kind = Column(String(32), primary_key=True)
    value = Column(BigInteger, nullable=False)
    expires_at = Column(DateTime(timezone=True))
    reason = Column(String(500), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), nullable=False)


class AiQuotaEntry(Base):
    __tablename__ = "ai_quota_entries"
    __table_args__ = (
        Index("ix_ai_quota_user_day", "user_id", "day"),
        Index("ix_ai_quota_user_start", "user_id", "kind", "started_at"),
        Index("ix_ai_quota_cleanup", "day"),
    )

    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"))
    day = Column(Date, nullable=False)
    started_at = Column(DateTime(timezone=True))
    feature = Column(String(64), nullable=False)
    kind = Column(String(16), nullable=False)
    reserved_tokens = Column(BigInteger, nullable=False)
    charged_tokens = Column(BigInteger, nullable=False)
    settled = Column(Boolean, nullable=False)
    violation = Column(String(40))


class AiOperationsState(Base):
    __tablename__ = "ai_operations_state"
    id = Column(Integer, primary_key=True)
    disabled = Column(Boolean, nullable=False, default=False, server_default=false())
    disabled_features = Column(JSON, nullable=False)
    quota_mode = Column(String(8))


class AiSpendMonth(Base):
    __tablename__ = "ai_spend_months"
    month = Column(Date, primary_key=True)
    microusd = Column(BigInteger, nullable=False, server_default="0")


class AuthAttemptWindow(Base):
    __tablename__ = "auth_attempt_windows"
    subject = Column(String(64), primary_key=True)
    minute = Column(BigInteger, nullable=False, index=True)
    attempts = Column(Integer, nullable=False)


class AiUsageEvent(Base):
    __tablename__ = "ai_usage_events"
    __table_args__ = (Index("ix_ai_usage_events_user_time", "user_id", "started_at"),
                      Index("ix_ai_usage_events_day_time", "day", "started_at"))
    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"))
    day = Column(Date, nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=False)
    feature = Column(String(64), nullable=False)
    provider = Column(String(24), nullable=False)
    model = Column(String(128), nullable=False)
    input_tokens = Column(Integer, nullable=False)
    output_tokens = Column(Integer, nullable=False)
    estimated = Column(Boolean, nullable=False)
    estimated_cost_microusd = Column(BigInteger, nullable=True)
    cache_hit = Column(Boolean, nullable=False, server_default=false())
    duration_ms = Column(Integer, nullable=False)
    outcome = Column(String(16), nullable=False)
    error_type = Column(String(32))


class AiUsageDaily(Base):
    __tablename__ = "ai_usage_daily"
    __table_args__ = (Index("ix_ai_usage_daily_user_day", "user_id", "day"),)
    estimated_cost_microusd = Column(BigInteger, nullable=False, server_default="0")
    priced_calls = Column(BigInteger, nullable=False, server_default="0")
    cache_hits = Column(BigInteger, nullable=False, server_default="0")
    day = Column(Date, primary_key=True)
    owner_key = Column(Integer, primary_key=True)
    feature = Column(String(64), primary_key=True)
    provider = Column(String(24), primary_key=True)
    model = Column(String(128), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"))
    input_tokens = Column(BigInteger, nullable=False)
    output_tokens = Column(BigInteger, nullable=False)
    calls = Column(BigInteger, nullable=False)
    failures = Column(BigInteger, nullable=False)
    timeouts = Column(BigInteger, nullable=False)
    estimates = Column(BigInteger, nullable=False)


class AdminAccessGuard(Base):
    __tablename__ = "admin_access_guard"
    id = Column(Integer, primary_key=True)
    revision = Column(Integer, nullable=False)


class AdminReadWindow(Base):
    __tablename__ = "admin_read_windows"
    admin_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    minute = Column(BigInteger, nullable=False)
    requests = Column(Integer, nullable=False)


class AdminAction(Base):
    __tablename__ = "admin_actions"
    id = Column(Uuid, primary_key=True, default=uuid.uuid4)
    actor_ref = Column("actor_id", Integer)
    actor_label = Column(String(128))
    target_ref = Column("target_id", Integer)
    source = Column(String(24), nullable=False)
    action = Column(String(32), nullable=False)
    before = Column(JSON)
    after = Column(JSON)
    created_at = Column(DateTime(timezone=True), nullable=False)


class AdminOperationReceipt(Base):
    """Keep account request deduplication independent of audit retention."""
    __tablename__ = "admin_operation_receipts"
    actor_id = Column(Integer, primary_key=True)
    operation_id = Column(String(64), primary_key=True)


class FlashcardDeck(Base):
    __tablename__ = 'flashcard_decks'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    title = Column(String(160), nullable=False)
    description = Column(String(2000), nullable=False, default='')
    jlpt_level = Column(String(2), nullable=True)
    topic = Column(String(100), nullable=False, default='')
    is_private = Column(Boolean, nullable=False, default=True, server_default='true')
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (Index('ix_flashcard_decks_owner_time', 'user_id', 'updated_at'), {'sqlite_autoincrement': True})


class FlashcardCard(Base):
    __tablename__ = 'flashcard_cards'
    id = Column(Integer, primary_key=True)
    deck_id = Column(Integer, ForeignKey('flashcard_decks.id', ondelete='CASCADE'), nullable=False, index=True)
    position = Column(Integer, nullable=False)
    front = Column(String(1000), nullable=False)
    back = Column(String(2000), nullable=False)
    reading = Column(String(500), nullable=False, default='')
    note = Column(String(2000), nullable=False, default='')
    fingerprint = Column(String(64), nullable=False)
    __table_args__ = (UniqueConstraint('deck_id', 'fingerprint', name='uq_flashcard_content'), {'sqlite_autoincrement': True})


class FlashcardProgress(Base):
    __tablename__ = 'flashcard_progress'
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    card_id = Column(Integer, ForeignKey('flashcard_cards.id', ondelete='CASCADE'), primary_key=True)
    state = Column(String(12), nullable=False, default='new')
    stage = Column(Integer, nullable=False, default=0)
    due_at = Column(DateTime(timezone=True), nullable=True)
    correct = Column(Integer, nullable=False, default=0)
    wrong = Column(Integer, nullable=False, default=0)
    last_reviewed_at = Column(DateTime(timezone=True), nullable=True)
    starred = Column(Boolean, nullable=False, default=False)
    __table_args__ = (Index('ix_flashcard_progress_owner_due', 'user_id', 'due_at'),)


class FlashcardSession(Base):
    __tablename__ = 'flashcard_sessions'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    request_key = Column(String(64), nullable=False)
    payload_hash = Column(String(64), nullable=False)
    mode = Column(String(20), nullable=False)
    card_count = Column(Integer, nullable=False)
    correct = Column(Integer, nullable=False)
    wrong = Column(Integer, nullable=False)
    duration_seconds = Column(Integer, nullable=False)
    results = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (UniqueConstraint('user_id', 'request_key', name='uq_flashcard_session_request'),
                      Index('ix_flashcard_sessions_owner_time', 'user_id', 'created_at'))


class FlashcardTransfer(Base):
    __tablename__ = 'flashcard_transfers'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    source_key = Column(String(64), nullable=False)
    deck_id = Column(Integer, ForeignKey('flashcard_decks.id', ondelete='SET NULL'), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (UniqueConstraint('user_id', 'source_key', name='uq_flashcard_transfer'),)


class FlashcardAssessment(Base):
    __tablename__ = 'flashcard_assessments'
    id = Column(String(36), primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    deck_id = Column(Integer, ForeignKey('flashcard_decks.id', ondelete='CASCADE'), nullable=False)
    request_key = Column(String(64), nullable=False)
    payload_hash = Column(String(64), nullable=False)
    mode = Column(String(12), nullable=False)
    status = Column(String(12), nullable=False, default='active')
    questions = Column(JSON, nullable=False)
    result = Column(JSON, nullable=True)
    submission_hash = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (UniqueConstraint('user_id', 'request_key', name='uq_flashcard_assessment_request'),
        Index('ix_flashcard_assessment_owner_time', 'user_id', 'created_at'))


class MinigameRoom(Base):
    __tablename__ = "minigame_rooms"

    code = Column(String(8), primary_key=True)
    created_at = Column(DateTime(timezone=True), nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=True)
    questions = Column(JSON, nullable=False)
    game = Column(String(16))
    mode = Column(String(12))
    level = Column(String(2))
    settings = Column(JSON)
    status = Column(String(12), index=True)
    version = Column(Integer)
    host_seat = Column(Integer)
    match_number = Column(Integer)
    current_round = Column(Integer)
    finished_at = Column(DateTime(timezone=True))
    expires_at = Column(DateTime(timezone=True))
    wake_at = Column(DateTime(timezone=True))
    winner_seat = Column(Integer)
    finish_reason = Column(String(20))


class MinigameRoomPlayer(Base):
    __tablename__ = "minigame_room_players"
    __table_args__ = (
        UniqueConstraint("room_code", "user_id", name="uq_minigame_room_player"),
        UniqueConstraint("room_code", "seat", name="uq_minigame_room_seat"),
        Index("uq_minigame_room_active_player", "user_id", "active_slot", unique=True),
    )

    id = Column(Integer, primary_key=True)
    room_code = Column(String(8), ForeignKey("minigame_rooms.code", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    seat = Column(Integer, nullable=False)
    joined_at = Column(DateTime(timezone=True), nullable=False)
    left_at = Column(DateTime(timezone=True), nullable=True)
    answers = Column(JSON, nullable=False)
    display_name = Column(String(64))
    avatar = Column(JSON)
    ready = Column(Boolean)
    last_seen_at = Column(DateTime(timezone=True))
    score = Column(Integer)
    rank = Column(Integer)
    active_slot = Column(Integer)
    kicked = Column(Boolean)
    playing_match = Column(Integer)


class MinigameRoomAction(Base):
    __tablename__ = "minigame_room_actions"
    __table_args__ = (Index("ix_minigame_room_action_owner_time", "user_id", "created_at"),)

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    request_id = Column(String(36), primary_key=True)
    command = Column(JSON, nullable=False)
    result = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class MinigameRoomRound(Base):
    __tablename__ = "minigame_room_rounds"
    __table_args__ = (UniqueConstraint("room_code", "match_number", "number", name="uq_minigame_room_round"),)

    id = Column(Integer, primary_key=True)
    room_code = Column(String(8), ForeignKey("minigame_rooms.code", ondelete="CASCADE"), nullable=False)
    match_number = Column(Integer, nullable=False)
    number = Column(Integer, nullable=False)
    public = Column(JSON, nullable=False)
    answer_key = Column(JSON, nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    deadline_at = Column(DateTime(timezone=True), nullable=False)
    ended_at = Column(DateTime(timezone=True))


class MinigameRoomAnswer(Base):
    __tablename__ = "minigame_room_answers"
    __table_args__ = (UniqueConstraint("round_id", "player_id", name="uq_minigame_room_answer"),)

    id = Column(Integer, primary_key=True)
    round_id = Column(Integer, ForeignKey("minigame_room_rounds.id", ondelete="CASCADE"), nullable=False)
    player_id = Column(Integer, ForeignKey("minigame_room_players.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    submission = Column(JSON, nullable=False)
    received_at = Column(DateTime(timezone=True), nullable=False)
    correct = Column(Boolean, nullable=False)
    score = Column(Integer, nullable=False)
    attempts = Column(Integer, nullable=False)


class MinigameRoomResult(Base):
    __tablename__ = "minigame_room_results"
    __table_args__ = (UniqueConstraint("room_code", "match_number", "user_id", name="uq_minigame_room_result"),)

    id = Column(Integer, primary_key=True)
    room_code = Column(String(8), ForeignKey("minigame_rooms.code", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    match_number = Column(Integer, nullable=False)
    game = Column(String(16), nullable=False)
    level = Column(String(2), nullable=False)
    score = Column(Integer, nullable=False)
    rank = Column(Integer, nullable=False)
    correct_count = Column(Integer, nullable=False)
    average_ms = Column(Integer)
    outcome = Column(String(20), nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=False)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    username = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    is_active = Column(Boolean, default=True)
    role = Column(String(12), nullable=False, server_default="user")
    ai_locked = Column(Boolean, nullable=False, server_default=false())
    locked_at = Column(DateTime(timezone=True), nullable=True)
    locked_by = Column(Integer, nullable=True)
    lock_reason = Column(String(500), nullable=True)
    lock_public = Column(Boolean, nullable=True)
    locked_until = Column(DateTime(timezone=True), nullable=True)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    temporary_until = Column(DateTime(timezone=True), nullable=True)
    sessions_revoked_at = Column(DateTime(timezone=True), nullable=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_email_digest = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # User preferences
    current_jlpt_level = Column(String, default="N5")  # N5, N4, N3, N2, N1
    placement_override = Column(JSON, nullable=True)
    learning_goals = Column(JSON, default=list)
    exercise_points = Column(Integer, default=0, server_default="0", nullable=False)
    ui_language = Column(String(2), nullable=True)
    avatar_type = Column(String(12), nullable=True)
    avatar_code = Column(String(32), nullable=True)
    avatar_color = Column(String(16), nullable=True)
    avatar_updated_at = Column(DateTime(timezone=True), nullable=True)
    avatar_upload_key = Column(String(32), nullable=True)
    avatar_upload_window_at = Column(Integer, nullable=True)
    avatar_upload_attempts = Column(Integer, nullable=True)

    @property
    def avatar_asset_path(self):
        from ..data.avatar_catalog import PRESET_AVATARS

        if self.avatar_type == "preset":
            return PRESET_AVATARS.get(self.avatar_code, {}).get("asset_path")
        if self.avatar_type == "upload" and self.avatar_upload_key:
            return f"/auth/me/avatar/image/{self.avatar_upload_key}"
        return None

    # Relationships
    chat_history = relationship("ChatHistory", back_populates="user")
    learning_sessions = relationship("LearningSession", back_populates="user")
    chat_folders = relationship("ChatFolder", back_populates="user")
    chat_conversations = relationship("ChatConversation", back_populates="user")


# Historical numbers never cascade. Legacy ORM lookups expose only live accounts.
def live_account(reference):
    return column_property(sa_select(User.id).where(User.id == reference, User.deleted_at.is_(None),
                                               User.created_at <= AdminAction.created_at)
                           .correlate_except(User).scalar_subquery())


AdminAction.actor_id = live_account(AdminAction.actor_ref)
AdminAction.target_id = live_account(AdminAction.target_ref)


class AvatarMedia(Base):
    __tablename__ = "avatar_media"

    key = Column(String(32), primary_key=True)
    delete_after = Column(DateTime(timezone=True), index=True, nullable=True)


class UserBadge(Base):
    __tablename__ = "user_badges"
    __table_args__ = (
        CheckConstraint("tier IN ('bronze', 'silver', 'gold')", name="ck_user_badge_tier"),
        CheckConstraint("pin_slot BETWEEN 1 AND 3", name="ck_user_badge_pin_slot"),
        CheckConstraint("coins_granted >= 0", name="ck_user_badge_coins"),
        UniqueConstraint("user_id", "pin_slot", name="uq_user_badge_pin_slot"),
    )

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    badge_code = Column(String(32), primary_key=True)
    tier = Column(String(8), primary_key=True)
    earned_at = Column(DateTime(timezone=True), nullable=False)
    progress_snapshot = Column(JSON, nullable=False)
    coins_granted = Column(Integer, nullable=False, server_default="0")
    seen_at = Column(DateTime(timezone=True), nullable=True)
    pin_slot = Column(Integer, nullable=True)


class WeeklyLearningGoal(Base):
    __tablename__ = "weekly_learning_goals"
    __table_args__ = (
        CheckConstraint("study_days BETWEEN 1 AND 7", name="ck_weekly_learning_goal_days"),
        CheckConstraint("lessons BETWEEN 1 AND 100", name="ck_weekly_learning_goal_lessons"),
    )
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    study_days = Column(Integer, nullable=False, default=4, server_default="4")
    lessons = Column(Integer, nullable=False, default=10, server_default="10")
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class ExerciseHistory(Base):
    __tablename__ = "exercise_history"
    __table_args__ = (
        UniqueConstraint("user_id", "source_type", "source_id", name="uq_exercise_history_source"),
        Index("ix_exercise_history_user_fingerprint", "user_id", "fingerprint"),
        Index("ix_exercise_history_user_last_served", "user_id", "last_served_at"),
    )
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    source_type = Column(String(32), nullable=False)
    source_id = Column(String(160), nullable=False)
    fingerprint = Column(String(64), nullable=False)
    normalized_content = Column(Text, nullable=False)
    jlpt_level = Column(String(2), nullable=False)
    skill = Column(String(24), nullable=False)
    served_count = Column(Integer, nullable=False, default=0, server_default="0")
    last_served_at = Column(DateTime(timezone=True), nullable=False)
    last_result = Column(Boolean, nullable=True)
    last_answered_at = Column(DateTime(timezone=True), nullable=True)
    correct_streak = Column(Integer, nullable=False, default=0, server_default="0")
    due_at = Column(DateTime(timezone=True), nullable=True)
    last_context = Column(String(32), nullable=False)


class ExerciseDelivery(Base):
    __tablename__ = "exercise_deliveries"
    __table_args__ = (
        UniqueConstraint("user_id", "context", "context_ref", "source_type", "source_id", name="uq_exercise_delivery_ref"),
        Index("ix_exercise_deliveries_user_context", "user_id", "context", "context_ref"),
        Index("ix_exercise_deliveries_history", "history_id"),
    )
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    history_id = Column(Integer, ForeignKey("exercise_history.id", ondelete="CASCADE"), nullable=False)
    source_type = Column(String(32), nullable=False)
    source_id = Column(String(160), nullable=False)
    context = Column(String(32), nullable=False)
    context_ref = Column(String(160), nullable=False)
    served_at = Column(DateTime(timezone=True), nullable=False)
    answered_at = Column(DateTime(timezone=True), nullable=True)
    result = Column(Boolean, nullable=True)


class PlacementAttempt(Base):
    __tablename__ = "placement_attempts"
    __table_args__ = (Index("ix_placement_attempts_user_created", "user_id", "created_at"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    status = Column(String(20), nullable=False, default="in_progress")
    language = Column(String(2), nullable=False)
    bank = Column(JSON, nullable=False)
    questions = Column(JSON, nullable=False, default=list)
    answers = Column(JSON, nullable=False, default=list)
    available_levels = Column(JSON, nullable=False)
    target_level = Column(String(2), nullable=False, default="N5")
    skill_scores = Column(JSON, nullable=True)
    recommended_level = Column(String(2), nullable=True)
    result = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)
    assessment_mode = Column(String(24), nullable=False, default="legacy", server_default="legacy")
    selected_level = Column(String(2), nullable=True)
    estimated_level = Column(String(2), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    total_score = Column(Float, nullable=True)
    scoring_version = Column(String(30), nullable=False, default="legacy-v1", server_default="legacy-v1")
    estimation_version = Column(String(30), nullable=False, default="legacy-v1", server_default="legacy-v1")
    revision = Column(Integer, nullable=False, default=0, server_default="0")


class PlacementStimulus(Base):
    __tablename__ = "placement_stimuli"
    __table_args__ = (UniqueConstraint("source_key", "version", name="uq_placement_stimulus_version"),)
    id = Column(Integer, primary_key=True)
    source_key = Column(String(160), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    kind = Column(String(12), nullable=False)
    content = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class PlacementQuestionBank(Base):
    __tablename__ = "placement_questions"
    __table_args__ = (
        UniqueConstraint("source_key", "version", name="uq_placement_question_version"),
        Index("ix_placement_question_published", "publication_status", "level", "skill"),
    )
    id = Column(Integer, primary_key=True)
    source_key = Column(String(160), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    level = Column(String(2), nullable=False)
    skill = Column(String(12), nullable=False)
    question_type = Column(String(20), nullable=False, default="mcq")
    payload = Column(JSON, nullable=False)
    answer_key = Column(JSON, nullable=False)
    explanation = Column(JSON, nullable=False)
    difficulty = Column(Integer, nullable=False)
    source = Column(JSON, nullable=False)
    publication_status = Column(String(16), nullable=False, default="draft")
    is_demo = Column(Boolean, nullable=False, default=True)
    stimulus_id = Column(Integer, ForeignKey("placement_stimuli.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class PlacementAttemptItem(Base):
    __tablename__ = "placement_attempt_items"
    __table_args__ = (
        UniqueConstraint("attempt_id", "source_key", name="uq_placement_attempt_source"),
        UniqueConstraint("attempt_id", "position", name="uq_placement_attempt_position"),
    )
    id = Column(Integer, primary_key=True)
    attempt_id = Column(Integer, ForeignKey("placement_attempts.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(Integer, ForeignKey("placement_questions.id"), nullable=True)
    source_key = Column(String(160), nullable=False)
    position = Column(Integer, nullable=False)
    snapshot = Column(JSON, nullable=False)
    user_answer = Column(JSON, nullable=True)
    is_correct = Column(Boolean, nullable=True)
    revision = Column(Integer, nullable=False, default=0, server_default="0")
    answered_at = Column(DateTime(timezone=True), nullable=True)


class UserGameProfile(Base):
    __tablename__ = "user_game_profiles"
    __table_args__ = (CheckConstraint("points_balance >= 0", name="ck_user_game_profiles_balance_nonnegative"),)

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    points_balance = Column(Integer, nullable=False, default=0, server_default="0")
    current_streak = Column(Integer, nullable=False, default=0, server_default="0")
    longest_streak = Column(Integer, nullable=False, default=0, server_default="0")
    last_completed_date = Column(Date, nullable=True)
    active_theme_id = Column(String, nullable=False, default="classic", server_default="classic")
    active_background_id = Column(String, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class PointTransaction(Base):
    __tablename__ = "point_transactions"
    __table_args__ = (
        CheckConstraint("amount <> 0", name="ck_point_transactions_amount_nonzero"),
        UniqueConstraint("idempotency_key", name="uq_point_transactions_idempotency_key"),
        Index("ix_point_transactions_user_created", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    amount = Column(Integer, nullable=False)
    reason = Column(String, nullable=False)
    ref_type = Column(String, nullable=True)
    ref_id = Column(String, nullable=True)
    idempotency_key = Column(String, nullable=False)
    balance_after = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class GoldShopCode(Base):
    """A permanent SKU reference for immutable receipts, even after catalog deletion."""
    __tablename__ = "gold_shop_codes"
    item_type = Column(String(32), primary_key=True)
    item_id = Column(String(64), primary_key=True)
    purchased = Column(Boolean, nullable=False, default=False, server_default=sa_text("false"))
    pending_removal = Column(String(32))


class GoldShopContent(Base):
    __tablename__ = "gold_shop_content"
    __table_args__ = (
        ForeignKeyConstraint(["item_type", "item_id"], ["gold_shop_items.item_type", "gold_shop_items.item_id"]),
        CheckConstraint("status IN ('draft', 'selling', 'archived')", name="ck_gold_content_status"),
    )
    item_id = Column(String(64), primary_key=True)
    item_type = Column(String(32), nullable=False)
    status = Column(String(12), nullable=False)
    translations = Column(JSON, nullable=False)
    template = Column(String(40))
    image_key = Column(String(32), nullable=False, unique=True)


class ShopUploadQuota(Base):
    __tablename__ = "shop_upload_quotas"
    admin_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    started = Column(BigInteger, nullable=False)
    attempts = Column(Integer, nullable=False)


class GoldShopItem(Base):
    __tablename__ = "gold_shop_items"
    __table_args__ = (
        CheckConstraint("price >= 0 AND display_order >= 0 AND revenue >= 0", name="ck_gold_shop_nonnegative"),
        CheckConstraint("item_type <> 'theme' OR item_id <> 'classic' OR "
                        "(price = 0 AND for_sale AND sale_price IS NULL)", name="ck_gold_shop_classic"),
        CheckConstraint("(sale_price IS NULL AND sale_start IS NULL AND sale_end IS NULL) OR "
                        "(sale_price IS NOT NULL AND sale_price >= 0 AND sale_price < price AND "
                        "sale_start IS NOT NULL AND sale_end IS NOT NULL AND sale_start < sale_end)",
                        name="ck_gold_shop_sale"),
    )

    item_type = Column(String(32), primary_key=True)
    item_id = Column(String(64), primary_key=True)
    price = Column(Integer, nullable=False)
    for_sale = Column(Boolean, nullable=False, default=True, server_default=sa_text("true"))
    display_order = Column(Integer, nullable=False)
    name_key = Column(String(160), nullable=False)
    description_key = Column(String(160), nullable=False)
    unlock_condition = Column(JSON)
    sale_price = Column(Integer)
    sale_start = Column(DateTime(timezone=True))
    sale_end = Column(DateTime(timezone=True))
    revenue = Column(BigInteger, nullable=False, default=0, server_default="0")
    version = Column(Integer, nullable=False, default=1, server_default="1")
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))


class GoldShopChange(Base):
    __tablename__ = "gold_shop_changes"
    __table_args__ = (
        ForeignKeyConstraint(["item_type", "item_id"], ["gold_shop_codes.item_type", "gold_shop_codes.item_id"]),
        UniqueConstraint("item_type", "item_id", "version", name="uq_gold_shop_change"),
        UniqueConstraint("actor_id", "request_key", name="uq_gold_shop_request"),
    )
    id = Column(Integer, primary_key=True)
    item_type = Column(String(32), nullable=False)
    item_id = Column(String(64), nullable=False)
    version = Column(Integer, nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    request_key = Column(String(64), nullable=False)
    old_price = Column(Integer, nullable=False)
    new_price = Column(Integer, nullable=False)
    before = Column(JSON, nullable=False)
    after = Column(JSON, nullable=False)
    reason = Column(String(500), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class UserUnlockedItem(Base):
    __tablename__ = "user_unlocked_items"
    __table_args__ = (
        CheckConstraint("item_type IN ('theme', 'background')", name="ck_user_unlocked_items_type"),
        UniqueConstraint("user_id", "item_type", "item_id", name="uq_user_unlocked_item"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    item_type = Column(String, nullable=False)
    item_id = Column(String, nullable=False)
    price_paid = Column(Integer, nullable=False)
    unlocked_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class UserPet(Base):
    __tablename__ = "user_pets"
    __table_args__ = (
        CheckConstraint("species IN ('cat', 'dog')", name="ck_user_pets_species"),
        CheckConstraint("exp >= 0 AND satiety >= 0", name="ck_user_pets_progress"),
    )

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    species = Column(String(3), nullable=False)
    enabled = Column(Boolean, nullable=False, server_default=false())
    enabled_since = Column(DateTime(timezone=True), nullable=True)
    exp = Column(Integer, nullable=False, server_default="0")
    satiety = Column(Integer, nullable=False, server_default="0")
    satiety_date = Column(Date, nullable=True)
    last_fed_date = Column(Date, nullable=True)
    last_study_date = Column(Date, nullable=True)
    name = Column(String(24), nullable=True)
    level = Column(Integer, nullable=False, server_default="1")
    satiety_value = Column(Numeric(9, 6), nullable=True)
    happiness = Column(Numeric(9, 6), nullable=False, server_default="65")
    adopted_at = Column(DateTime(timezone=True), nullable=True)
    state_updated_at = Column(DateTime(timezone=True), nullable=True)
    last_interaction_at = Column(DateTime(timezone=True), nullable=True)
    food_exp_day = Column(Date, nullable=True)
    food_exp_bonus = Column(Integer, nullable=False, server_default="0")


class PetInventory(Base):
    __tablename__ = "pet_inventory"
    __table_args__ = (CheckConstraint("quantity >= 0", name="ck_pet_inventory_quantity"),)

    user_id = Column(Integer, ForeignKey("user_pets.user_id", ondelete="CASCADE"), primary_key=True)
    item_id = Column(String(40), primary_key=True)
    quantity = Column(Integer, nullable=False)


class PetEquipment(Base):
    __tablename__ = "pet_equipment"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "item_id"], ["pet_inventory.user_id", "pet_inventory.item_id"],
            name="fk_pet_equipment_owned_item", ondelete="CASCADE",
        ),
        CheckConstraint("slot IN ('hat', 'shirt', 'glasses', 'charm', 'timer')", name="ck_pet_equipment_slot"),
    )

    user_id = Column(Integer, primary_key=True)
    slot = Column(String(8), primary_key=True)
    item_id = Column(String(40), nullable=False)


class PetEvent(Base):
    __tablename__ = "pet_events"
    __table_args__ = (
        UniqueConstraint("idempotency_key", name="uq_pet_events_idempotency_key"),
        Index("ix_pet_events_user_day", "user_id", "app_day"),
        CheckConstraint(
            "base_exp >= 0 AND bonus_exp >= 0 AND eligible_base_exp BETWEEN 0 AND base_exp AND gold_delta <= 0",
            name="ck_pet_events_amounts",
        ),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("user_pets.user_id", ondelete="CASCADE"), nullable=False)
    source = Column(String(16), nullable=False)
    source_id = Column(String(64), nullable=False)
    app_day = Column(Date, nullable=False)
    base_exp = Column(Integer, nullable=False)
    bonus_exp = Column(Integer, nullable=False)
    eligible_base_exp = Column(Integer, nullable=False)
    gold_delta = Column(Integer, nullable=False)
    idempotency_key = Column(String(128), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class DailyTask(Base):
    __tablename__ = "daily_tasks"
    __table_args__ = (
        CheckConstraint("status IN ('in_progress', 'completed')", name="ck_daily_tasks_status"),
        UniqueConstraint("user_id", "task_date", name="uq_daily_tasks_user_date"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_date = Column(Date, nullable=False)
    status = Column(String(20), nullable=False, default="in_progress", server_default="in_progress")
    total_items = Column(Integer, nullable=False)
    correct_count = Column(Integer, nullable=False, default=0, server_default="0")
    points_awarded = Column(Integer, nullable=False, default=0, server_default="0")
    streak_after = Column(Integer, nullable=False, default=0, server_default="0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)


class DailyTaskItem(Base):
    __tablename__ = "daily_task_items"
    __table_args__ = (
        CheckConstraint("item_type IN ('grammar', 'kanji', 'vocab', 'flashcard', 'listening')", name="ck_daily_task_items_type"),
        UniqueConstraint("daily_task_id", "position", name="uq_daily_task_item_position"),
    )

    id = Column(Integer, primary_key=True)
    daily_task_id = Column(Integer, ForeignKey("daily_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    position = Column(Integer, nullable=False)
    item_type = Column(String(20), nullable=False)
    source_id = Column(String, nullable=False)
    question_type = Column(String(30), nullable=False)
    payload = Column(JSON, nullable=False)
    answer_key = Column(JSON, nullable=False)
    user_answer = Column(JSON, nullable=True)
    is_correct = Column(Boolean, nullable=True)
    time_spent_ms = Column(Integer, nullable=False, default=0, server_default="0")
    answered_at = Column(DateTime(timezone=True), nullable=True)


class StudyItemStat(Base):
    __tablename__ = "study_item_stats"
    __table_args__ = (
        CheckConstraint("item_type IN ('kanji', 'vocab')", name="ck_study_item_stats_type"),
        UniqueConstraint("user_id", "item_type", "item_id", name="uq_study_item_stat"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    item_type = Column(String(10), nullable=False)
    item_id = Column(String, nullable=False)
    attempts = Column(Integer, nullable=False, default=0, server_default="0")
    wrong_count = Column(Integer, nullable=False, default=0, server_default="0")
    last_wrong_at = Column(DateTime(timezone=True), nullable=True)
    last_seen_at = Column(DateTime(timezone=True), nullable=True)


class ReminderSettings(Base):
    __tablename__ = "reminder_settings"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    timezone = Column(String(100), nullable=False, default="Asia/Ho_Chi_Minh", server_default="Asia/Ho_Chi_Minh")
    reminder_time = Column(String(5), nullable=False, default="20:00", server_default="20:00")
    days_of_week = Column(JSON, nullable=False, default=lambda: list(range(7)))
    types = Column(JSON, nullable=False, default=lambda: ["daily_task", "streak_risk", "review_due"])
    quiet_start = Column(String(5), nullable=False, default="22:00", server_default="22:00")
    quiet_end = Column(String(5), nullable=False, default="07:00", server_default="07:00")
    push_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    max_per_day = Column(Integer, nullable=False, default=3, server_default="3")
    snooze_until = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("dedupe_key", name="uq_notifications_dedupe_key"),
        Index("ix_notifications_user_created", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    type = Column(String(40), nullable=False)
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    url = Column(String(500), nullable=False, default="/daily", server_default="/daily")
    data = Column(JSON, nullable=False, default=dict)
    dedupe_key = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    read_at = Column(DateTime(timezone=True), nullable=True)
    push_sent_at = Column(DateTime(timezone=True), nullable=True)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    __table_args__ = (UniqueConstraint("endpoint", name="uq_push_subscriptions_endpoint"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    endpoint = Column(Text, nullable=False)
    p256dh = Column(Text, nullable=False)
    auth = Column(Text, nullable=False)
    user_agent = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_success_at = Column(DateTime(timezone=True), nullable=True)
    failed_count = Column(Integer, nullable=False, default=0, server_default="0")


class ChatFolder(Base):
    __tablename__ = "chat_folders"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(Text, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    user = relationship("User", back_populates="chat_folders")


class ChatConversation(Base):
    __tablename__ = "chat_conversations"
    __table_args__ = (
        Index("ix_chat_conversations_user_activity", "user_id", "last_activity_at"),
        Index("ix_chat_conversations_user_folder", "user_id", "folder_id"),
        Index("ix_chat_conversations_user_pinned", "user_id", "is_pinned"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    folder_id = Column(Uuid(as_uuid=True), ForeignKey("chat_folders.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(Text, nullable=False)
    title_is_auto = Column(Boolean, nullable=False, default=True, server_default="true")
    is_pinned = Column(Boolean, nullable=False, default=False, server_default="false")
    mode = Column(String(10), nullable=False, default="text", server_default="text")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_activity_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    user = relationship("User", back_populates="chat_conversations")


class ChatHistory(Base):
    __tablename__ = "chat_history"
    __table_args__ = (Index("ix_chat_history_conversation_time", "conversation_id", "created_at", "id"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    question = Column(Text, nullable=False)
    answer = Column(Text, nullable=False)
    jlpt_level = Column(String)  # Predicted JLPT level
    grammar_points = Column(JSON)  # Extracted grammar points
    translation = Column(Text)  # Vietnamese translation if requested
    sources = Column(JSON)  # RAG sources used
    input_mode = Column(String(20), nullable=True, default="text", server_default="text")
    conversation_id = Column(Uuid(as_uuid=True), nullable=True, index=True)
    scenario = Column(String(80), nullable=True)
    feedback = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User", back_populates="chat_history")


class MinigameRewardRound(Base):
    __tablename__ = 'minigame_reward_rounds'
    id = Column(String(36), primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    client_id = Column(String(180), nullable=False)
    game = Column(String(20), nullable=False)
    level = Column(String(2), nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)
    coins = Column(Integer, nullable=False, default=0, server_default='0')
    result = Column(JSON, nullable=True)
    pet_context = Column(JSON, nullable=True)
    __table_args__ = (UniqueConstraint('user_id', 'client_id', name='uq_minigame_reward_client'),
                     CheckConstraint('coins >= 0', name='ck_minigame_reward_coins'),
                     Index('ix_minigame_reward_user_time', 'user_id', 'finished_at'))


class ShiritoriMatch(Base):
    __tablename__ = "shiritori_matches"
    __table_args__ = (
        UniqueConstraint("user_id", "start_key", name="uq_shiritori_match_start"),
        UniqueConstraint("user_id", "active_slot", name="uq_shiritori_match_active"),
        CheckConstraint("active_slot = 1", name="ck_shiritori_active_slot"),
        CheckConstraint("mode IN ('practice', 'rewarded')", name="ck_shiritori_mode"),
        CheckConstraint("difficulty IN ('easy', 'normal', 'hard')", name="ck_shiritori_difficulty"),
        Index("ix_shiritori_match_owner_time", "user_id", "created_at"),
    )

    id = Column(String(36), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    start_key = Column(String(36), nullable=False)
    level = Column(String(2), nullable=False)
    difficulty = Column(String(8), nullable=False)
    mode = Column(String(8), nullable=False)
    active_slot = Column(Integer, nullable=True)
    state = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    opens_at = Column(DateTime(timezone=True), nullable=False)
    deadline_at = Column(DateTime(timezone=True), nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)


class ShiritoriAction(Base):
    __tablename__ = "shiritori_actions"
    __table_args__ = (
        UniqueConstraint("match_id", "request_key", name="uq_shiritori_action_request"),
        Index("ix_shiritori_action_owner_time", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    match_id = Column(String(36), ForeignKey("shiritori_matches.id", ondelete="CASCADE"), nullable=False)
    request_key = Column(String(36), nullable=False)
    fingerprint = Column(String(64), nullable=False)
    kind = Column(String(8), nullable=False)
    response = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class MinigameLearningEvent(Base):
    __tablename__ = 'minigame_learning_events'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    event_key = Column(String(180), nullable=False)
    game = Column(String(20), nullable=False)
    source_type = Column(String(12), nullable=False)
    source_id = Column(String(80), nullable=False)
    action = Column(String(12), nullable=False)
    answer = Column(String(120), nullable=False, default='')
    jlpt_level = Column(String(2), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (UniqueConstraint('user_id','event_key',name='uq_minigame_learning_event'),
        Index('ix_minigame_learning_user_time','user_id','created_at'),
        Index('ix_minigame_learning_source','user_id','source_type','source_id'))


class UserKanjiStudyProgress(Base):
    __tablename__ = 'user_kanji_study_progress'
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    character = Column(String(1), primary_key=True)
    level = Column(String(2), nullable=False)
    method = Column(String(12), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class UserKanjiNote(Base):
    __tablename__ = 'user_kanji_notes'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    kanji = Column(String(1), nullable=False)
    sino_vietnamese = Column(String(80), nullable=False, default='')
    meaning_vi = Column(String(2000), nullable=False, default='')
    mnemonic = Column(String(2000), nullable=False, default='')
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint('user_id','kanji',name='uq_user_kanji_note'),)


class ChatAnswerFeedback(Base):
    __tablename__ = 'chat_answer_feedback'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    conversation_id = Column(Uuid(as_uuid=True), ForeignKey('chat_conversations.id', ondelete='CASCADE'), nullable=True)
    chat_history_id = Column(Integer, ForeignKey('chat_history.id', ondelete='CASCADE'), nullable=False)
    rating = Column(String(12), nullable=False)
    comment = Column(String(1000), nullable=False, default='')
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    __table_args__ = (
        UniqueConstraint('user_id', 'chat_history_id', name='uq_chat_answer_feedback_owner'),
        CheckConstraint("rating IN ('helpful', 'incorrect')", name='ck_chat_answer_feedback_rating'),
        Index('ix_chat_answer_feedback_user_time', 'user_id', 'updated_at'),
    )


class KanjiWritingAttempt(Base):
    __tablename__ = "kanji_writing_attempts"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    attempt_key = Column(String(36), nullable=False)
    kanji = Column(String(1), nullable=False)
    jlpt_level = Column(String(2), nullable=False)
    mode = Column(String(12), nullable=False)
    result = Column(JSON, nullable=False)
    elapsed_seconds = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (
        UniqueConstraint('user_id', 'attempt_key', name='uq_kanji_writing_attempt_key'),
        Index('ix_kanji_writing_user_time', 'user_id', 'created_at'),
    )


class KanjiWritingReport(Base):
    __tablename__ = "kanji_writing_reports"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    report_key = Column(String(36), nullable=False)
    attempt_key = Column(String(36), nullable=False)
    kanji = Column(String(1), nullable=False)
    strokes = Column(JSON, nullable=False)
    result = Column(JSON, nullable=False)
    comment = Column(String(2000), nullable=False, default='')
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    __table_args__ = (
        UniqueConstraint('user_id', 'report_key', name='uq_kanji_writing_report_key'),
        Index('ix_kanji_writing_report_user_time', 'user_id', 'created_at'),
    )


class LearningSession(Base):
    __tablename__ = "learning_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    session_type = Column(String, nullable=False)  # "chat", "grammar", "translation", "quiz"
    topic = Column(String)
    practice_metadata = Column(JSON, nullable=True)
    difficulty_level = Column(String)  # N5-N1
    duration_minutes = Column(Integer)
    questions_answered = Column(Integer, default=0)
    correct_answers = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True))

    # Relationships
    user = relationship("User", back_populates="learning_sessions")


class GrammarTranslationReport(Base):
    __tablename__='grammar_translation_reports'
    id=Column(Integer,primary_key=True)
    user_id=Column(Integer,ForeignKey('users.id',ondelete='CASCADE'),nullable=False,index=True)
    text=Column(Text,nullable=False)
    translation=Column(Text,nullable=False)
    comment=Column(String(1000),nullable=False,default='')
    created_at=Column(DateTime(timezone=True),server_default=func.now(),nullable=False)


class GrammarGeneratedSet(Base):
    __tablename__ = 'grammar_generated_sets'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    title = Column(String(120), nullable=False)
    jlpt_level = Column(String(2), nullable=False)
    question_ids = Column(JSON, nullable=False, default=list)
    question_types = Column(JSON, nullable=False, default=list)
    report = Column(JSON, nullable=False, default=dict)
    last_session_id = Column(Integer, ForeignKey('learning_sessions.id', ondelete='SET NULL'), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class VoiceConversation(Base):
    __tablename__ = "voice_conversations"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    scenario_id = Column(String(80), nullable=False)
    jlpt_level = Column(String(2), nullable=False)
    status = Column(String(20), nullable=False, default="active", server_default="active")
    started_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    ended_at = Column(DateTime(timezone=True), nullable=True)
    summary = Column(JSON, nullable=True)


class ListeningLesson(Base):
    __tablename__ = "listening_lessons"

    id = Column(Integer, primary_key=True)
    title = Column(String(200), nullable=False)
    jlpt_level = Column(String(2), nullable=False, index=True)
    topic = Column(String(80), nullable=False, index=True)
    description = Column(Text, nullable=True)
    segments = Column(JSON, nullable=False)
    audio_path = Column(String(255), nullable=True)
    duration_ms = Column(Integer, nullable=False, default=0, server_default="0")
    source = Column(String(20), nullable=False, default="seed", server_default="seed")
    is_published = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    source_document_id = Column(Integer, ForeignKey("documents.id", ondelete="SET NULL"), nullable=True, index=True)
    video_url = Column(String(500), nullable=True)
    video_provider = Column(String(20), nullable=True)
    video_id = Column(String(64), nullable=True)
    source_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ListeningAttempt(Base):
    __tablename__ = "listening_attempts"
    __table_args__ = (
        CheckConstraint("mode IN ('dictation', 'comprehension', 'cloze')", name="ck_listening_attempts_mode"),
        Index("ix_listening_attempts_user_created", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    lesson_id = Column(Integer, ForeignKey("listening_lessons.id", ondelete="CASCADE"), nullable=False, index=True)
    mode = Column(String(20), nullable=False)
    score = Column(Float, nullable=False)
    details = Column(JSON, nullable=True)
    duration_ms = Column(Integer, nullable=False, default=0, server_default="0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AuthSession(Base):
    __tablename__ = 'auth_sessions'
    id = Column(String(64), primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    refresh_hash = Column(String(64), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, nullable=False, default=False, server_default='false')


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    scope = Column(String(12), nullable=False, default=lambda context: "personal" if context.get_current_parameters().get("user_id") is not None else "system", server_default="system", index=True)
    __table_args__ = (CheckConstraint("(scope = 'system' AND user_id IS NULL) OR (scope = 'personal' AND user_id IS NOT NULL)", name="ck_documents_scope_owner"),)
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False)
    document_type = Column(String, nullable=False)  # "grammar", "vocabulary", "lesson", "example"
    jlpt_level = Column(String)  # N5-N1
    tags = Column(JSON, default=list)
    source_url = Column(String)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Vector embedding metadata
    embedding_id = Column(String)  # ChromaDB document ID
    chunk_index = Column(Integer, default=0)


class GrammarRule(Base):
    __tablename__ = "grammar_rules"

    id = Column(Integer, primary_key=True, index=True)
    rule_name = Column(String, nullable=False)
    japanese_pattern = Column(String, nullable=False)
    meaning = Column(Text, nullable=False)
    usage_notes = Column(Text)
    examples = Column(JSON, default=list)  # List of example sentences
    jlpt_level = Column(String, nullable=False)
    difficulty_score = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class GrammarLesson(Base):
    __tablename__ = 'grammar_lessons'
    id = Column(Integer, primary_key=True)
    source_key = Column(String(160), nullable=False, unique=True)
    grammar_rule_id = Column(Integer, ForeignKey('grammar_rules.id', ondelete='RESTRICT'), nullable=False, unique=True)
    jlpt_level = Column(String(2), nullable=False, index=True)
    sort_order = Column(Integer, nullable=False)
    formation = Column(Text, nullable=False)
    meaning = Column(Text, nullable=False)
    usage_notes = Column(Text, nullable=False, default='')
    examples = Column(JSON, nullable=False, default=list)
    common_errors = Column(JSON, nullable=False, default=list)
    comparisons = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    grammar_rule = relationship('GrammarRule')


class GrammarLessonProgress(Base):
    __tablename__ = 'grammar_lesson_progress'
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    lesson_id = Column(Integer, ForeignKey('grammar_lessons.id', ondelete='CASCADE'), primary_key=True)
    status = Column(String(16), nullable=False, default='studied', server_default='studied')
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    __table_args__ = (CheckConstraint("status IN ('studied', 'mastered')", name='ck_grammar_lesson_progress_status'),)


class GrammarQuestion(Base):
    __tablename__ = "grammar_questions"
    __table_args__ = (
        CheckConstraint("question_type IN ('fill_blank', 'reorder', 'true_false', 'conjugation')", name="ck_grammar_question_type"),
        CheckConstraint("source IN ('seed', 'ai', 'manual')", name="ck_grammar_question_source"),
        UniqueConstraint("question_type", "prompt", name="uq_grammar_question_type_prompt"),
        Index("ix_grammar_questions_bank", "jlpt_level", "question_type", "grammar_rule_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    grammar_rule_id = Column(Integer, ForeignKey("grammar_rules.id", ondelete="SET NULL"), nullable=True)
    jlpt_level = Column(String(2), nullable=False)
    question_type = Column(String(20), nullable=False)
    prompt = Column(Text, nullable=False)
    payload = Column(JSON, nullable=False, default=dict)
    correct_answer = Column(JSON, nullable=False)
    accepted_answers = Column(JSON)
    explanation_vi = Column(Text, nullable=False)
    examples = Column(JSON, nullable=False, default=list)
    source = Column(String(10), nullable=False, default="manual")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    source_document_id = Column(Integer, ForeignKey("documents.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    grammar_rule = relationship("GrammarRule")


class GrammarPracticeAttempt(Base):
    __tablename__ = "grammar_practice_attempts"
    __table_args__ = (Index("ix_grammar_practice_attempts_user_created", "user_id", "created_at"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    learning_session_id = Column(Integer, ForeignKey("learning_sessions.id", ondelete="CASCADE"), nullable=False)
    question_id = Column(Integer, ForeignKey("grammar_questions.id", ondelete="SET NULL"), nullable=True)
    grammar_rule_id = Column(Integer, ForeignKey("grammar_rules.id", ondelete="SET NULL"), nullable=True)
    jlpt_level = Column(String(2), nullable=False)
    question_type = Column(String(20), nullable=False)
    user_answer = Column(JSON, nullable=False)
    is_correct = Column(Boolean, nullable=False)
    time_spent_ms = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    grammar_rule = relationship("GrammarRule")
    question = relationship("GrammarQuestion")


class Kanji(Base):
    __tablename__ = "kanji"
    __table_args__ = (
        CheckConstraint("char_length(character) = 1", name="ck_kanji_single_character"),
        CheckConstraint("jlpt_level IN ('N5', 'N4', 'N3', 'N2', 'N1')", name="ck_kanji_jlpt_level"),
    )

    id = Column(Integer, primary_key=True, index=True)
    character = Column(String(1), unique=True, index=True, nullable=False)
    meaning_vi = Column(Text, nullable=False)
    jlpt_level = Column(String(2), nullable=False, index=True)
    stroke_count = Column(Integer)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    readings = relationship(
        "KanjiReading",
        back_populates="kanji",
        cascade="all, delete-orphan",
        order_by="KanjiReading.id",
    )
    examples = relationship(
        "KanjiExample",
        back_populates="kanji",
        cascade="all, delete-orphan",
        order_by="KanjiExample.id",
    )
    vocabulary_links = relationship("VocabularyKanji", back_populates="kanji")


class KanjiReading(Base):
    __tablename__ = "kanji_readings"
    __table_args__ = (
        UniqueConstraint("kanji_id", "reading_type", "reading", name="uq_kanji_reading"),
        CheckConstraint("reading_type IN ('onyomi', 'kunyomi')", name="ck_kanji_reading_type"),
    )

    id = Column(Integer, primary_key=True, index=True)
    kanji_id = Column(Integer, ForeignKey("kanji.id", ondelete="CASCADE"), nullable=False, index=True)
    reading_type = Column(String(10), nullable=False, index=True)
    reading = Column(String, nullable=False, index=True)
    romaji = Column(String)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    kanji = relationship("Kanji", back_populates="readings")


class KanjiExample(Base):
    __tablename__ = "kanji_examples"

    id = Column(Integer, primary_key=True, index=True)
    kanji_id = Column(Integer, ForeignKey("kanji.id", ondelete="CASCADE"), nullable=False, index=True)
    sentence = Column(Text, nullable=False)
    reading = Column(Text, nullable=False)
    romaji = Column(Text)
    meaning_vi = Column(Text)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    kanji = relationship("Kanji", back_populates="examples")


class Vocabulary(Base):
    __tablename__ = "vocabulary"
    __table_args__ = (
        UniqueConstraint("japanese_word", "reading", name="uq_vocabulary_word_reading"),
        CheckConstraint("jlpt_level IN ('N5', 'N4', 'N3', 'N2', 'N1')", name="ck_vocabulary_jlpt_level"),
        Index("uq_vocabulary_source_id", "source", "source_id", unique=True),
        Index("ix_vocabulary_level_pos", "jlpt_level", "part_of_speech"),
        Index("ix_vocabulary_romaji", "romaji"),
    )

    id = Column(Integer, primary_key=True, index=True)
    japanese_word = Column(String, nullable=False, index=True)
    reading = Column(String, nullable=False, index=True)  # Hiragana/Katakana reading
    romaji = Column(String)
    meaning = Column(Text, nullable=False)
    meaning_en = Column(Text)
    meaning_vi_status = Column(String(12), nullable=False, default="reviewed", server_default="reviewed")
    meaning_vi_source = Column(String(80), nullable=False, default="legacy", server_default="legacy")
    source = Column(String(40))
    source_id = Column(String(100))
    jmdict_id = Column(BigInteger, index=True)
    dataset_version = Column(String(120))
    source_metadata = Column(JSON, default=dict)
    search_text = Column(Text, nullable=False, default="", server_default="")
    translation_attempted_at = Column(DateTime(timezone=True))
    part_of_speech = Column(String)  # noun, verb, adjective, etc.
    jlpt_level = Column(String, nullable=False, index=True)
    example_sentences = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    kanji_links = relationship(
        "VocabularyKanji",
        back_populates="vocabulary",
        cascade="all, delete-orphan",
        order_by="VocabularyKanji.position_in_word",
    )


@event.listens_for(Vocabulary, "before_insert")
@event.listens_for(Vocabulary, "before_update")
def _index_vocabulary(_mapper, _connection, row):
    from ..services.vocabulary_text import search_text
    row.search_text = search_text(row)


class VocabularyKanji(Base):
    __tablename__ = "vocabulary_kanji"
    __table_args__ = (
        UniqueConstraint("vocabulary_id", "kanji_id", "position_in_word", name="uq_vocabulary_kanji_position"),
        CheckConstraint("position_in_word > 0", name="ck_vocabulary_kanji_position_positive"),
    )

    id = Column(Integer, primary_key=True, index=True)
    vocabulary_id = Column(
        Integer,
        ForeignKey("vocabulary.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kanji_id = Column(Integer, ForeignKey("kanji.id", ondelete="RESTRICT"), nullable=False, index=True)
    position_in_word = Column(Integer, nullable=False)

    vocabulary = relationship("Vocabulary", back_populates="kanji_links")
    kanji = relationship("Kanji", back_populates="vocabulary_links")


class InternshipProfile(Base):
    __tablename__ = "internship_profiles"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    current_industry = Column(String(50), nullable=False, default="it", server_default="it")
    current_level = Column(Integer, nullable=False, default=1, server_default="1")  # 1: N5, 2: N4, 3: N3, 4: N2, 5: N1
    exp_points = Column(Integer, nullable=False, default=0, server_default="0")
    company_name = Column(String(120), nullable=False, default="株式会社ネクステック", server_default="株式会社ネクステック")
    job_title = Column(String(100), nullable=False, default="Thực tập sinh IT mới", server_default="Thực tập sinh IT mới")
    interview_passed = Column(Boolean, nullable=False, default=False, server_default="false")
    total_interviews = Column(Integer, nullable=False, default=0, server_default="0")
    total_scenarios_completed = Column(Integer, nullable=False, default=0, server_default="0")
    manner_score_avg = Column(Float, nullable=False, default=0.0, server_default="0.0")
    keigo_score_avg = Column(Float, nullable=False, default=0.0, server_default="0.0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    user = relationship("User")


class InternshipSession(Base):
    __tablename__ = "internship_sessions"
    __table_args__ = (
        CheckConstraint("session_type IN ('interview', 'workplace')", name="ck_internship_sessions_type"),
        Index("ix_internship_sessions_user", "user_id", "created_at"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    session_type = Column(String(20), nullable=False)  # "interview" | "workplace"
    industry = Column(String(50), nullable=False)
    level = Column(Integer, nullable=False, default=1)  # 1-5
    scenario_id = Column(String(80), nullable=False)
    status = Column(String(20), nullable=False, default="in_progress", server_default="in_progress")
    current_turn = Column(Integer, nullable=False, default=0, server_default="0")
    max_turns = Column(Integer, nullable=False, default=4, server_default="4")
    overall_score = Column(Float, nullable=False, default=0.0, server_default="0.0")
    grammar_score = Column(Float, nullable=False, default=0.0, server_default="0.0")
    keigo_score = Column(Float, nullable=False, default=0.0, server_default="0.0")
    manner_score = Column(Float, nullable=False, default=0.0, server_default="0.0")
    turns_data = Column(JSON, nullable=False, default=list)
    final_feedback = Column(JSON, nullable=True)
    offer_letter = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User")


