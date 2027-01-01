from .services.production_security import SecurityHeaders, browser_boundary, validate, hardened
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from contextlib import asynccontextmanager
import os
import logging
import asyncio

from .core.config import settings
from .core.database import engine, Base, SessionLocal
from .api import auth, chat, chat_conversations, analysis, library, game, kanji, grammar_practice, grammar_lessons, rewards, daily, reminders, notifications, push, listening, internship
from .api import placement, learning, kanji_writing, chat_feedback, kanji_notes, minigame_learning, minigame_rewards, flashcards, kanji_study
from .api import badges, minigame_rooms, pets, shiritori
from .api import admin_ai, admin_ai_packages, admin_auth, ai_plans
from .services.ai_gateway import AiRequestContext, gateway
from .services.ai_quota import sessions as quota_sessions
from .services.ai_usage import UsageWorker
from .services.ai_packages import schedule_loop
from .api import payments
from .services.ai_billing import billing_loop
from .services.payment_gateways import check_settings
from .services import badge_events
from .services.kanji_dictionary_service import kanji_dictionary_service
from .services.avatar_media import cleanup_loop, stop_cleanup
from .services.reminder_scheduler import start_reminder_scheduler, stop_reminder_scheduler
from .api import dictionary

try:
    from ml.kanji_recognizer import get_model_info
except ImportError:  # pragma: no cover - optional ML runtime
    get_model_info = None

logger = logging.getLogger(__name__)

# Create database tables
@asynccontextmanager
async def lifespan(app: FastAPI):
    validate(settings)
    check_settings()
    logging.getLogger("uvicorn.access").addFilter(payments.RedactPaymentQuery())
    # Startup
    if settings.app_environment == "production" and settings.ai_external_features and settings.ai_monthly_budget_microusd is None:
        logger.warning("Paid AI requests are disabled because the production monthly AI budget is unset")
    from .services.data_health import warn_data_state
    warn_data_state(engine, logger, settings)  # Advisory only; never migrates or seeds at application startup.
    # Placement schema evolves through Alembic, including existing attempt columns.
    Base.metadata.create_all(bind=engine, tables=[table for table in Base.metadata.sorted_tables if not table.name.startswith(("placement_", "exercise_", "weekly_learning_", "kanji_writing_", "chat_answer_feedback", "user_kanji_notes", "minigame_learning_", "minigame_reward_", "flashcard_"))])
    if settings.seed_bundled_grammar:
        from .services.bundled_grammar import sync_bundled_grammar
        with SessionLocal() as db:
            try:
                grammar_report = sync_bundled_grammar(db)
                db.commit()
            except Exception:
                db.rollback()
                raise
        logger.info('[Grammar lessons] bundled sources: %s', grammar_report)
    dictionary_report = kanji_dictionary_service.validate()
    # Read-only warm-up moves dictionary/tokenizer initialization off the first analysis.
    from .services.grammar_pipeline import lexicon, morphology,kanji_levels
    warmups=await asyncio.gather(asyncio.to_thread(lexicon),asyncio.to_thread(morphology),asyncio.to_thread(kanji_levels),return_exceptions=True)
    for value in warmups:
        if isinstance(value,Exception):logger.warning('grammar_warmup_failed type=%s',type(value).__name__)
    logger.info("[Dictionary] total entries: %s", dictionary_report["total_entries"])
    logger.info("[Dictionary] valid entries: %s", dictionary_report["valid_entries"])
    logger.info("[Dictionary] missing metadata: %s", dictionary_report["missing_metadata_count"])
    if get_model_info:
        model_info = get_model_info()
        logger.info("[Recognition] Dictionary classes: %s", model_info.get("dictionary_classes", 0))
        logger.info("[Recognition] Model classes: %s", model_info.get("classes_count", 0))
        if model_info.get("dictionary_classes") != model_info.get("classes_count"):
            logger.warning("[Recognition] %s", model_info.get("message"))
    if settings.reminders_enabled:
        start_reminder_scheduler()
    avatar_cleanup = asyncio.create_task(cleanup_loop())
    badge_events.install(SessionLocal)
    badge_worker = asyncio.create_task(badge_events.run_worker())
    room_worker = asyncio.create_task(minigame_rooms.run_room_worker())
    package_worker = asyncio.create_task(schedule_loop(SessionLocal))
    billing_worker = asyncio.create_task(billing_loop(SessionLocal))
    usage_worker = UsageWorker(SessionLocal, maintain=True)
    usage_worker.__enter__()
    gateway.quota_factory = quota_sessions()
    try:
        yield
    finally:
        badge_worker.cancel()
        room_worker.cancel()
        package_worker.cancel()
        billing_worker.cancel()
        await asyncio.gather(badge_worker, room_worker, package_worker, billing_worker, return_exceptions=True)
        await stop_cleanup(avatar_cleanup)
        await asyncio.to_thread(usage_worker.__exit__, None, None, None)
        gateway.quota_factory = None
        stop_reminder_scheduler()

# Create FastAPI app
app = FastAPI(
    title="SenpaiAI - Japanese Learning Assistant",
    description="A comprehensive Japanese learning platform powered by LLM + RAG technology",
    version="1.1.0",
    lifespan=lifespan,
    docs_url=None if hardened(settings) else "/docs",
    redoc_url=None if hardened(settings) else "/redoc",
    openapi_url=None if hardened(settings) else "/openapi.json",
    debug=settings.debug and not hardened(settings)
)


app.add_middleware(AiRequestContext)

# Add CORS middleware
allowed_origins, trusted_hosts = browser_boundary(settings)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] if hardened(settings) else ["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Export-Summary", "X-Export-Truncated", "X-AI-Fallback", "X-AI-External", "X-AI-Usage-Changed"],
)

# Add trusted host middleware
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=trusted_hosts
)
app.add_middleware(SecurityHeaders, production=hardened(settings))

# Include routers
app.include_router(auth.router)
app.include_router(payments.router)
app.include_router(badges.router)
app.include_router(badges.router, prefix="/api")
app.include_router(shiritori.router)
app.include_router(shiritori.router, prefix="/api")
app.include_router(minigame_rooms.router)
app.include_router(minigame_rooms.router, prefix="/api")
app.include_router(flashcards.router)
app.include_router(flashcards.router, prefix="/api")
app.include_router(learning.router)
app.include_router(learning.router, prefix="/api")
app.include_router(kanji_writing.router)
app.include_router(kanji_writing.router, prefix="/api")
app.include_router(placement.router)
app.include_router(placement.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(chat.router)
app.include_router(chat.router, prefix="/api")
app.include_router(ai_plans.router)
app.include_router(ai_plans.router, prefix="/api")
app.include_router(admin_ai.router)
app.include_router(admin_ai_packages.router)
from .api import admin_accounts, admin_shop
app.include_router(admin_accounts.router)
app.include_router(admin_shop.router)
app.include_router(admin_auth.router)
app.include_router(chat_feedback.router)
app.include_router(chat_feedback.router, prefix="/api")
app.include_router(kanji_notes.router)
app.include_router(kanji_notes.router, prefix="/api")
app.include_router(kanji_study.router)
app.include_router(kanji_study.router, prefix="/api")
app.include_router(minigame_learning.router)
app.include_router(minigame_learning.router, prefix="/api")
app.include_router(minigame_rewards.router)
app.include_router(minigame_rewards.router, prefix="/api")
app.include_router(chat_conversations.router)
app.include_router(chat_conversations.router, prefix="/api")
app.include_router(analysis.router)
app.include_router(analysis.router, prefix="/api")
app.include_router(library.router)
app.include_router(library.api_router)
app.include_router(game.router)
app.include_router(game.router, prefix="/api")
app.include_router(kanji.router)
app.include_router(kanji.router, prefix="/api")
app.include_router(dictionary.router)
app.include_router(dictionary.router, prefix="/api")
app.include_router(grammar_practice.router)
app.include_router(grammar_practice.router, prefix="/api")
app.include_router(grammar_lessons.router)
app.include_router(grammar_lessons.router, prefix="/api")
app.include_router(rewards.router)
app.include_router(rewards.router, prefix="/api")
app.include_router(pets.router)
app.include_router(pets.router, prefix="/api")
app.include_router(daily.router)
app.include_router(daily.router, prefix="/api")
app.include_router(reminders.router)
app.include_router(reminders.router, prefix="/api")
app.include_router(notifications.router)
app.include_router(notifications.router, prefix="/api")
app.include_router(push.router)
app.include_router(push.router, prefix="/api")
app.include_router(listening.router)
app.include_router(listening.router, prefix="/api")
app.include_router(internship.router)
app.include_router(internship.router, prefix="/api")

@app.get("/")
async def root():
    """Root endpoint with API information."""
    return {
        "message": "Welcome to SenpaiAI - Japanese Learning Assistant",
        "version": "1.0.0",
        "docs": app.docs_url,
        "redoc": app.redoc_url,
        "features": [
            "JWT Authentication",
            "Japanese Q&A with RAG",
            "Grammar Analysis",
            "JLPT Level Prediction",
            "Japanese ↔ Vietnamese Translation",
            "Mini Games (Quiz, Flashcard)",
            "Learning History",
            "Document Search"
        ]
    }

@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "message": "SenpaiAI is running properly"
    }

@app.exception_handler(RequestValidationError)
async def validation_error_handler(request, exc):
    # Pydantic includes rejected values in its errors. Keep only public diagnostics.
    errors = [{key: item[key] for key in ("loc", "msg", "type")} for item in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


# Global exception handler
@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.error("Unhandled backend exception type=%s", type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )

