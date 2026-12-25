import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status, Query
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import timedelta, datetime
from typing import Literal

from ..data.avatar_catalog import AVATAR_COLORS, PRESET_AVATARS, is_unlocked
from ..services import avatar_media
from ..core.database import get_db
from ..core.auth import (
    verify_password,
    get_password_hash,
    create_access_token,
    get_current_active_user,
    AI_ADMIN_EMAIL,
    is_ai_admin_email,
)
from ..core.config import settings
from ..models.database import (
    AdminAction, AdminReadWindow, AiAdmin, AiPackageAssignment, AiPackageLimitOverride, AiPackageVersion,
    AiPlanAssignment, AiQuotaEntry, AiTokenUsage, AiUsageDaily, AiUsageEvent,
    GrammarTranslationReport, MinigameRewardRound,
    ShiritoriAction, ShiritoriMatch, User as UserDB, UserBadge,
)
from ..models.schemas import (
    AvatarCatalog,
    AvatarUpdate,
    UserCreate,
    UserLogin,
    User,
    UserUpdate,
    Token,
    UserAvatar,
)

router = APIRouter(prefix="/auth", tags=["authentication"])

from pydantic import BaseModel, Field
from ..services import accounts
from ..services.auth_sessions import start_session, rotate_session, revoke_session
from ..services.auth_throttle import account_windows, apply as throttle_auth


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=1, max_length=512)


@router.post('/refresh', response_model=Token)
def refresh_session(payload: RefreshRequest, db: Session = Depends(get_db)):
    return rotate_session(db, payload.refresh_token)


@router.post('/logout', status_code=204)
def logout_session(payload: RefreshRequest, db: Session = Depends(get_db)):
    revoke_session(db, payload.refresh_token)



@router.post("/register", response_model=User, status_code=status.HTTP_201_CREATED)
async def register(user: UserCreate, request: Request, db: Session = Depends(get_db)):
    """Register a new user."""
    await run_in_threadpool(throttle_auth, db, request, "register", user.email)
    try:
        from ..services.admin_access import lock_access_changes
        hashed_password = await run_in_threadpool(get_password_hash, user.password)
        lock_access_changes(db)
        # Use the same write guard as the admin create endpoint.
        email = AI_ADMIN_EMAIL if is_ai_admin_email(user.email) else user.email
        condition = func.lower(UserDB.email) == email.lower()
        db_user = db.query(UserDB).filter(condition).first()
        if db_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already registered"
            )

        # Check if username already exists
        db_user = db.query(UserDB).filter(func.lower(UserDB.username) == user.username.lower()).first()
        if db_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Username already taken"
            )

        # Create new user
        db_user = UserDB(
            email=email,
            # New accounts only accept session-backed tokens, even if an erased email is registered again.
            sessions_revoked_at=accounts.now(),
            username=user.username,
            hashed_password=hashed_password,
            current_jlpt_level="N5",
            learning_goals=[]
        )

        db.add(db_user)
        db.commit()
        db.refresh(db_user)

        return db_user
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="registration_failed"
        )


@router.post("/login", response_model=Token)
async def login(user_credentials: UserLogin, request: Request, db: Session = Depends(get_db)):
    """Login user and return access token."""

    await run_in_threadpool(throttle_auth, db, request, "login", user_credentials.email)
    # Authenticate user by email or username
    user = db.query(UserDB).filter(
        (UserDB.email == user_credentials.email) | (UserDB.username == user_credentials.email)
    ).first()

    if not user or user.deleted_at or not await run_in_threadpool(verify_password, user_credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = accounts.verified(db, user)
    return start_session(db, user)


@router.post("/initial-password")
def initial_password(request: Request, db: Session = Depends(get_db), body: dict = None):
    # Never echo invalid credential values in validation errors.
    try:
        login_data = UserLogin.model_validate(body)
        password = body["new_password"]
        if not isinstance(password, str) or len(password.encode("utf-8")) > 72:
            raise ValueError()
        UserCreate(email=login_data.email, username="setup", password=password)
    except (TypeError, KeyError, ValueError):
        raise HTTPException(422, "invalid_password") from None
    throttle_auth(db, request, "login", login_data.email)
    user = db.query(UserDB).filter(UserDB.email == login_data.email).first()
    if not user or user.deleted_at or not verify_password(login_data.password, user.hashed_password):
        raise HTTPException(401, "Incorrect email or password")
    if password == login_data.password:
        raise HTTPException(422, "password_reused")
    user = accounts.verified(db, user, changing=True)
    user.hashed_password = get_password_hash(password)
    user.temporary_until = None
    accounts.revoke(db, user)
    accounts.record(db, None, user.id, "password_changed", "first_login")
    db.commit()
    return {"changed": True}


@router.get("/me", response_model=User)
async def get_current_user_info(current_user: User = Depends(get_current_active_user)):
    """Get current user information."""
    if getattr(current_user, "learning_goals", None) is None:
        current_user.learning_goals = []
    return current_user


@router.put("/me", response_model=User)
async def update_current_user(
        user_update: UserUpdate,
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)
):
    """Update current user information."""

    try:
        # Get fresh user from database
        db_user = db.query(UserDB).filter(UserDB.id == current_user.id).first()
        if not db_user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )

        # Retain the existing request field for older clients, but only a
        # confirmed placement attempt may change the stored JLPT level.
        if user_update.current_jlpt_level is not None and user_update.current_jlpt_level != db_user.current_jlpt_level:
            raise HTTPException(status_code=403, detail="jlpt_level_requires_placement")

        # Update user fields
        if user_update.username is not None:
            # Check if username is already taken
            existing_user = db.query(UserDB).filter(
                UserDB.username == user_update.username,
                UserDB.id != db_user.id
            ).first()
            if existing_user:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Username already taken"
                )
            db_user.username = user_update.username

        if user_update.learning_goals is not None:
            db_user.learning_goals = user_update.learning_goals

        if user_update.ui_language is not None:
            db_user.ui_language = user_update.ui_language

        db.commit()
        db.refresh(db_user)

        return db_user

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error updating user: {str(e)}"
        )


@router.get("/me/avatar/catalog", response_model=AvatarCatalog)
def get_avatar_catalog(_current_user: UserDB = Depends(get_current_active_user)):
    return {
        "presets": [
            {**item, "unlocked": is_unlocked(item)}
            for item in PRESET_AVATARS.values()
        ],
        "colors": AVATAR_COLORS,
        "upload": avatar_media.upload_policy(),
    }


@router.put("/me/avatar", response_model=UserAvatar)
def set_current_avatar(
    payload: AvatarUpdate,
    current_user: UserDB = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    if payload.type == "preset":
        preset = PRESET_AVATARS.get(payload.code)
        if preset is None or payload.color is not None:
            raise HTTPException(status_code=422, detail="avatar_invalid_selection")
        if not is_unlocked(preset):
            raise HTTPException(status_code=403, detail="avatar_locked")
        return avatar_media.save_choice(db, current_user.id, "preset", code=payload.code)

    if payload.code is not None:
        raise HTTPException(status_code=422, detail="avatar_invalid_selection")
    if payload.color is not None and payload.color not in AVATAR_COLORS:
        raise HTTPException(status_code=422, detail="avatar_invalid_color")
    return avatar_media.save_choice(db, current_user.id, "initials", color=None if payload.color == "theme" else payload.color)


@router.delete("/me/avatar", response_model=UserAvatar)
def reset_current_avatar(
    current_user: UserDB = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return avatar_media.save_choice(db, current_user.id, "initials")


@router.post("/me/avatar/upload", response_model=UserAvatar)
async def upload_current_avatar(
    request: Request,
    x: float = Query(0.5, ge=0, le=1),
    y: float = Query(0.5, ge=0, le=1),
    zoom: float = Query(1, ge=1, le=avatar_media.MAX_ZOOM),
    current_user: UserDB = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.id
    with avatar_media.upload_slot():
        await run_in_threadpool(avatar_media.reserve_attempt, db, user_id)
        length = request.headers.get("content-length", "")
        if length.isascii() and length.isdecimal() and (len(length) > 20 or int(length) > avatar_media.MAX_BYTES):
            raise HTTPException(413, detail="avatar_image_too_large")
        body = bytearray()
        try:
            async with asyncio.timeout(20):
                async for chunk in request.stream():
                    if len(body) + len(chunk) > avatar_media.MAX_BYTES:
                        raise HTTPException(413, detail="avatar_image_too_large")
                    body.extend(chunk)
        except TimeoutError as error:
            raise HTTPException(408, detail="avatar_upload_timeout") from error
        image = await run_in_threadpool(avatar_media.sanitize, body, x, y, zoom)
        return await run_in_threadpool(avatar_media.save_upload, db, user_id, image)


@router.get("/me/avatar/image/{key}")
def get_current_avatar_image(
    key: str,
    request: Request,
    representation: Literal["webp", "base64"] = "webp",
    current_user: UserDB = Depends(get_current_active_user),
):
    if current_user.avatar_type != "upload" or key != current_user.avatar_upload_key:
        raise HTTPException(404, detail="avatar_image_missing")
    image = avatar_media.read_avatar(key)
    if image is None:
        raise HTTPException(404, detail="avatar_image_missing")
    etag = f'"{key}-{representation}"'
    headers = {
        "Cache-Control": "private, no-cache",
        "Vary": "Authorization",
        "ETag": etag,
        "X-Content-Type-Options": "nosniff",
    }
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    if representation == "base64":
        from fastapi.responses import JSONResponse
        return JSONResponse(avatar_media.avatar_export(image), headers=headers)
    return Response(image, media_type="image/webp", headers=headers)


@router.get("/me/export/download")
def download_personal_data(
        format: str = Query("json", pattern="^(json|zip)$"),
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)):
    from ..services.personal_export import build_archive
    return build_archive(db, current_user, format)


@router.get("/me/export/report")
def personal_learning_report(
        language: str = Query("vi", pattern="^(vi|en)$"),
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)):
    from fastapi.responses import Response
    from ..services.personal_export import report_html, export_day
    return Response(report_html(db, current_user, language), media_type="text/html",
                    headers={"Cache-Control": "no-store", "Content-Disposition": f'attachment; filename="senpaiai-{export_day()}.html"',
                             "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff"})


@router.get("/me/export")
async def export_user_data(
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)
):
    """Export all user learning data."""
    from ..models.database import ChatConversation, ChatFolder, ChatHistory, LearningSession, VoiceConversation, KanjiWritingAttempt, KanjiWritingReport, ChatAnswerFeedback, UserKanjiNote, MinigameLearningEvent
    from ..services.placement_profile import profile_summary
    from ..services.exercise_selection import export_history
    from ..services.learning_history import LearningSnapshot
    from ..services.learning_progress import export_progress
    from ..services.personal_export import export_ai_data

    try:
        # Get chat history
        chat_history = db.query(ChatHistory) \
            .filter(ChatHistory.user_id == current_user.id) \
            .order_by(ChatHistory.created_at.desc()) \
            .all()

        chat_conversations = db.query(ChatConversation).filter(
            ChatConversation.user_id == current_user.id
        ).order_by(ChatConversation.created_at.asc()).all()
        chat_folders = db.query(ChatFolder).filter(
            ChatFolder.user_id == current_user.id
        ).order_by(ChatFolder.sort_order, ChatFolder.created_at).all()
        voice_conversations = db.query(VoiceConversation).filter(
            VoiceConversation.user_id == current_user.id
        ).all()
        voice_by_id = {conversation.id: conversation for conversation in voice_conversations}

        # Get learning sessions
        learning_sessions = db.query(LearningSession) \
            .filter(LearningSession.user_id == current_user.id) \
            .order_by(LearningSession.created_at.desc()) \
            .all()

        from ..models.database import DailyTask
        recent_daily_tasks = db.query(DailyTask).filter(DailyTask.user_id == current_user.id) \
            .order_by(DailyTask.task_date.desc()).limit(30).all()

        from ..models.database import PointTransaction, UserGameProfile, UserUnlockedItem
        rewards_profile = db.query(UserGameProfile).filter(UserGameProfile.user_id == current_user.id).first()
        point_transactions = db.query(PointTransaction).filter(PointTransaction.user_id == current_user.id) \
            .order_by(PointTransaction.created_at.desc(), PointTransaction.id.desc()).limit(100).all()
        unlocked_items = db.query(UserUnlockedItem).filter(UserUnlockedItem.user_id == current_user.id).all()
        from ..models.database import ReminderSettings
        reminder_settings = db.query(ReminderSettings).filter(ReminderSettings.user_id == current_user.id).first()

        from ..services.flashcards import export_data as export_flashcards
        from ..services.personal_export import export_badge_data, export_room_data, export_shiritori_data, legacy_pet_data
        # Format data for export
        export_data = {
            "flashcards": export_flashcards(db, current_user.id),
            "pet_companion": legacy_pet_data(db, current_user.id),
            "badges": export_badge_data(db, current_user.id),
            "shiritori": export_shiritori_data(db, current_user.id),
            "minigame_rooms": export_room_data(db, current_user.id),
            "learning_progress": export_progress(LearningSnapshot(db, current_user)),
            "minigame_learning_events": [{"event_id":row.event_key,"game":row.game,"source_type":row.source_type,"source_id":row.source_id,"action":row.action,"answer":row.answer,"level":row.jlpt_level,"created_at":row.created_at.isoformat()}
                for row in db.query(MinigameLearningEvent).filter_by(user_id=current_user.id).order_by(MinigameLearningEvent.id).all()],
            "kanji_notes": [{"kanji":row.kanji,"sino_vietnamese":row.sino_vietnamese,"meaning_vi":row.meaning_vi,"mnemonic":row.mnemonic,"updated_at":row.updated_at.isoformat()}
                for row in db.query(UserKanjiNote).filter_by(user_id=current_user.id).order_by(UserKanjiNote.kanji).all()],
            "chat_answer_feedback": [{"message_id":row.chat_history_id,"conversation_id":str(row.conversation_id) if row.conversation_id else None,
                "rating":row.rating,"comment":row.comment,"created_at":row.created_at.isoformat(),"updated_at":row.updated_at.isoformat()}
                for row in db.query(ChatAnswerFeedback).filter_by(user_id=current_user.id).order_by(ChatAnswerFeedback.id).all()],
            "grammar_translation_reports": [{"id":row.id,"text":row.text,"translation":row.translation,"comment":row.comment,"created_at":row.created_at.isoformat()}
                for row in db.query(GrammarTranslationReport).filter_by(user_id=current_user.id)],
            "kanji_writing_reports": [{"report_id":row.report_key,"attempt_id":row.attempt_key,"kanji":row.kanji,"strokes":row.strokes,"result":row.result,"comment":row.comment,"created_at":row.created_at.isoformat()}
                for row in db.query(KanjiWritingReport).filter_by(user_id=current_user.id).order_by(KanjiWritingReport.id).all()],
            "kanji_writing_attempts": [{"attempt_id": row.attempt_key, "kanji": row.kanji,
                "level": row.jlpt_level, "mode": row.mode, "result": row.result,
                "elapsed_seconds": row.elapsed_seconds, "created_at": row.created_at.isoformat()}
                for row in db.query(KanjiWritingAttempt).filter_by(user_id=current_user.id).order_by(KanjiWritingAttempt.created_at).all()],
            "exercise_history": export_history(db, current_user.id),
            "placement": profile_summary(db, current_user),
            "user_profile": {
                "username": current_user.username,
                "email": current_user.email,
                "current_jlpt_level": current_user.current_jlpt_level,
                "learning_goals": current_user.learning_goals,
                "ui_language": current_user.ui_language,
                "avatar_type": current_user.avatar_type,
                "avatar_code": current_user.avatar_code,
                "avatar_color": current_user.avatar_color,
                "avatar_updated_at": current_user.avatar_updated_at,
                "avatar_upload_window_at": current_user.avatar_upload_window_at,
                "avatar_upload_attempts": current_user.avatar_upload_attempts,
                "created_at": current_user.created_at.isoformat() if current_user.created_at else None,
            },
            "chat_history": [
                {
                    "id": chat.id,
                    "question": chat.question,
                    "answer": chat.answer,
                    "jlpt_level": chat.jlpt_level,
                    "grammar_points": chat.grammar_points,
                    "translation": chat.translation,
                    "sources": chat.sources,
                    "input_mode": chat.input_mode,
                    "conversation_id": str(chat.conversation_id) if chat.conversation_id else None,
                    "scenario": chat.scenario,
                    "feedback": chat.feedback,
                    "created_at": chat.created_at.isoformat() if chat.created_at else None,
                }
                for chat in chat_history
            ],
            "chat_conversations": [
                {
                    "id": str(conversation.id),
                    "folder_id": str(conversation.folder_id) if conversation.folder_id else None,
                    "title": conversation.title,
                    "title_is_auto": conversation.title_is_auto,
                    "is_pinned": conversation.is_pinned,
                    "mode": conversation.mode,
                    "created_at": conversation.created_at.isoformat() if conversation.created_at else None,
                    "last_activity_at": conversation.last_activity_at.isoformat() if conversation.last_activity_at else None,
                    "voice": ({
                        "scenario_id": voice_by_id[conversation.id].scenario_id,
                        "jlpt_level": voice_by_id[conversation.id].jlpt_level,
                        "status": voice_by_id[conversation.id].status,
                        "started_at": voice_by_id[conversation.id].started_at.isoformat() if voice_by_id[conversation.id].started_at else None,
                        "ended_at": voice_by_id[conversation.id].ended_at.isoformat() if voice_by_id[conversation.id].ended_at else None,
                        "summary": voice_by_id[conversation.id].summary,
                    } if conversation.id in voice_by_id else None),
                }
                for conversation in chat_conversations
            ],
            "chat_folders": [
                {
                    "id": str(folder.id), "name": folder.name,
                    "sort_order": folder.sort_order,
                    "created_at": folder.created_at.isoformat() if folder.created_at else None,
                }
                for folder in chat_folders
            ],
            "learning_sessions": [
                {
                    "id": session.id,
                    "session_type": session.session_type,
                    "topic": session.topic,
                    "difficulty_level": session.difficulty_level,
                    "duration_minutes": session.duration_minutes,
                    "questions_answered": session.questions_answered,
                    "correct_answers": session.correct_answers,
                    "created_at": session.created_at.isoformat() if session.created_at else None,
                    "completed_at": session.completed_at.isoformat() if session.completed_at else None,
                }
                for session in learning_sessions
            ],
            "recent_daily_tasks": [
                {"date": task.task_date.isoformat(), "status": task.status,
                 "total_items": task.total_items, "correct_count": task.correct_count,
                 "points_awarded": task.points_awarded, "streak_after": task.streak_after,
                 "completed_at": task.completed_at.isoformat() if task.completed_at else None}
                for task in recent_daily_tasks
            ],
            "rewards": {
                "profile": ({"points_balance": rewards_profile.points_balance,
                             "current_streak": rewards_profile.current_streak,
                             "longest_streak": rewards_profile.longest_streak,
                             "last_completed_date": rewards_profile.last_completed_date.isoformat() if rewards_profile.last_completed_date else None,
                             "active_theme_id": rewards_profile.active_theme_id,
                             "active_background_id": rewards_profile.active_background_id}
                            if rewards_profile else None),
                "recent_transactions": [
                    {"id": t.id, "amount": t.amount, "reason": t.reason, "ref_type": t.ref_type,
                     "ref_id": t.ref_id, "balance_after": t.balance_after,
                     "created_at": t.created_at.isoformat() if t.created_at else None}
                    for t in point_transactions
                ],
                "unlocked_items": [
                    {"item_type": x.item_type, "item_id": x.item_id, "price_paid": x.price_paid,
                     "unlocked_at": x.unlocked_at.isoformat() if x.unlocked_at else None}
                    for x in unlocked_items
                ],
            },
            "reminder_settings": ({
                "enabled": reminder_settings.enabled,
                "timezone": reminder_settings.timezone,
                "reminder_time": reminder_settings.reminder_time,
                "days_of_week": reminder_settings.days_of_week,
                "types": reminder_settings.types,
                "quiet_start": reminder_settings.quiet_start,
                "quiet_end": reminder_settings.quiet_end,
                "push_enabled": reminder_settings.push_enabled,
                "max_per_day": reminder_settings.max_per_day,
                "snooze_until": reminder_settings.snooze_until.isoformat() if reminder_settings.snooze_until else None,
            } if reminder_settings else None),
            "ai_plans": export_ai_data(db, current_user.id),
            "auth_attempt_windows": account_windows(db, current_user.email),
            "export_date": datetime.utcnow().isoformat(),
            "total_chat_messages": len(chat_history),
            "total_learning_sessions": len(learning_sessions),
        }

        if current_user.avatar_upload_key:
            export_data["avatar_image"] = avatar_media.avatar_export(avatar_media.read_avatar(current_user.avatar_upload_key))
        return export_data

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error exporting user data: {str(e)}"
        )


@router.post("/me/reset-progress", status_code=status.HTTP_200_OK)
async def reset_user_progress(
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)
):
    """Reset user's learning progress (chat history, learning sessions)."""
    from ..models.database import ChatConversation, ChatHistory, LearningSession, GrammarPracticeAttempt, VoiceConversation, KanjiWritingAttempt, KanjiWritingReport, ChatAnswerFeedback, MinigameLearningEvent
    from ..services.exercise_selection import clear_history

    try:
        clear_history(db, current_user.id)
        from ..services.flashcards import clear_data
        clear_data(db, current_user.id)
        db.query(KanjiWritingReport).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(KanjiWritingAttempt).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(MinigameLearningEvent).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(ChatAnswerFeedback).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        # Delete chat history
        db.query(ChatHistory).filter(ChatHistory.user_id == current_user.id).delete()
        db.query(VoiceConversation).filter(VoiceConversation.user_id == current_user.id).delete(synchronize_session=False)
        db.query(ChatConversation).filter(ChatConversation.user_id == current_user.id).delete(synchronize_session=False)

        # Explicit deletion also supports databases where FK cascade enforcement is disabled.
        from ..models.database import GrammarGeneratedSet
        db.query(GrammarGeneratedSet).filter_by(user_id=current_user.id).update({"last_session_id":None},synchronize_session=False)
        db.query(GrammarPracticeAttempt).filter(GrammarPracticeAttempt.user_id == current_user.id).delete(synchronize_session=False)

        # Delete learning sessions
        db.query(LearningSession).filter(LearningSession.user_id == current_user.id).delete()

        # Keep rewards progress: resetting lessons must not allow users to replay them for points.

        # Reset learning goals (optional - you can keep them or reset)
        # current_user.learning_goals = []

        db.commit()

        return {
            "message": "Progress reset successfully",
            "reset_items": ["chat_history", "chat_conversations", "voice_conversations", "learning_sessions", "grammar_practice_attempts", "exercise_history", "kanji_writing_attempts", "kanji_writing_reports", "chat_answer_feedback", "minigame_learning_events", "flashcard_progress", "flashcard_sessions", "flashcard_assessments"],
            "preserved_chat_items": ["chat_folders"],
            "preserved_items": ["rewards", "daily_tasks", "study_item_stats", "reminder_settings", "push_subscriptions", "flashcard_decks", "flashcard_cards", "flashcard_transfers", "user_pets", "pet_events", "pet_inventory", "pet_equipment", "user_badges"],
            "preserved_reason": "Giữ điểm, nhiệm vụ và thống kê học để tránh làm lại nhằm nhận điểm lần nữa.",
        }

    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error resetting progress: {str(e)}"
        )


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_current_user(
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db)
):
    return erase_account(db, current_user)


def erase_account(db, current_user, *, soft=False, actor=None, reason=None, operation_id=None):
    """One data purge path for self-service and administrator deletion."""
    from ..services.exercise_selection import clear_history
    from ..services.room_matches import delete_user_data as delete_room_data
    from ..services.admin_access import access_state, audit, guard_last_admin, lock_access_changes
    from .minigame_rooms import publish as publish_room
    try:
        lock_access_changes(db)
        current_user = avatar_media.lock_owner(db, current_user.id)
        guard_last_admin(db, current_user, remains_available=False)
        from ..services.ai_billing import anonymize
        anonymize(db, current_user.id)
        if current_user.role == "admin":
            audit(db, target_id=None, source="account_delete", action="admin_account_deleted",
                  before=access_state(current_user), after=None)
        avatar_key = current_user.avatar_upload_key
        changed_rooms = delete_room_data(db, current_user.id)
        clear_history(db, current_user.id)
        from ..services.flashcards import clear_data
        clear_data(db, current_user.id, decks=True)
        from ..models.database import (ChatConversation, ChatFolder, ChatHistory, LearningSession, GrammarPracticeAttempt, PointTransaction, VoiceConversation, ListeningAttempt,
                                       UserGameProfile, UserUnlockedItem, DailyTask, DailyTaskItem, StudyItemStat, PetEvent,
                                       UserPet, PetInventory, PetEquipment,
                                       ReminderSettings, Notification, PushSubscription, PlacementAttempt, PlacementAttemptItem, WeeklyLearningGoal, KanjiWritingAttempt, KanjiWritingReport, ChatAnswerFeedback, UserKanjiNote, MinigameLearningEvent)

        # Delete related data first
        for model in (AiTokenUsage, AiPlanAssignment, AiAdmin, AiUsageEvent, AiUsageDaily,
                      AiPackageAssignment, AiPackageLimitOverride, AiQuotaEntry):
            db.query(model).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        for model, column in ((AiPackageAssignment, AiPackageAssignment.assigned_by),
                              (AiPackageLimitOverride, AiPackageLimitOverride.created_by),
                              (AiPackageVersion, AiPackageVersion.created_by)):
            db.query(model).filter(column == current_user.id).update({column: None}, synchronize_session=False)
        db.query(AdminReadWindow).filter_by(admin_id=current_user.id).delete(synchronize_session=False)
        account_windows(db, current_user.email, remove=True)
        for column in ((AdminAction.actor_id,) if soft else (AdminAction.actor_id, AdminAction.target_id)):
            db.query(AdminAction).filter(column == current_user.id).update({column: None}, synchronize_session=False)
        db.query(GrammarTranslationReport).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(MinigameRewardRound).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(ShiritoriAction).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(ShiritoriMatch).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(MinigameLearningEvent).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(UserKanjiNote).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(ChatAnswerFeedback).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(KanjiWritingReport).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(KanjiWritingAttempt).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(ChatHistory).filter(ChatHistory.user_id == current_user.id).delete()
        db.query(VoiceConversation).filter(VoiceConversation.user_id == current_user.id).delete(synchronize_session=False)
        db.query(ChatConversation).filter(ChatConversation.user_id == current_user.id).delete(synchronize_session=False)
        db.query(ChatFolder).filter(ChatFolder.user_id == current_user.id).delete(synchronize_session=False)
        db.query(ListeningAttempt).filter(ListeningAttempt.user_id == current_user.id).delete(synchronize_session=False)
        from ..models.database import GrammarGeneratedSet
        db.query(GrammarGeneratedSet).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(GrammarPracticeAttempt).filter(GrammarPracticeAttempt.user_id == current_user.id).delete(synchronize_session=False)
        db.query(LearningSession).filter(LearningSession.user_id == current_user.id).delete()

        # Explicitly remove reward rows for databases with FK cascade enforcement disabled.
        db.query(PointTransaction).filter(PointTransaction.user_id == current_user.id).delete(synchronize_session=False)
        db.query(UserUnlockedItem).filter(UserUnlockedItem.user_id == current_user.id).delete(synchronize_session=False)
        db.query(UserGameProfile).filter(UserGameProfile.user_id == current_user.id).delete(synchronize_session=False)
        task_ids = db.query(DailyTask.id).filter(DailyTask.user_id == current_user.id)
        db.query(DailyTaskItem).filter(DailyTaskItem.daily_task_id.in_(task_ids)).delete(synchronize_session=False)
        db.query(DailyTask).filter(DailyTask.user_id == current_user.id).delete(synchronize_session=False)
        db.query(UserPet.user_id).filter_by(user_id=current_user.id).with_for_update().first()
        db.query(PetEquipment).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(PetInventory).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(PetEvent).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(UserPet).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(StudyItemStat).filter(StudyItemStat.user_id == current_user.id).delete(synchronize_session=False)
        db.query(Notification).filter(Notification.user_id == current_user.id).delete(synchronize_session=False)
        db.query(UserBadge).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id).delete(synchronize_session=False)
        db.query(ReminderSettings).filter(ReminderSettings.user_id == current_user.id).delete(synchronize_session=False)

        placement_ids = db.query(PlacementAttempt.id).filter(PlacementAttempt.user_id == current_user.id)
        db.query(PlacementAttemptItem).filter(PlacementAttemptItem.attempt_id.in_(placement_ids)).delete(synchronize_session=False)
        db.query(PlacementAttempt).filter(PlacementAttempt.user_id == current_user.id).delete(synchronize_session=False)

        # A soft deletion retains the account row, so ON DELETE CASCADE cannot clean these records.
        from ..models import database as data
        for owned in (data.GrammarLessonProgress, data.UserKanjiStudyProgress, data.InternshipSession, data.InternshipProfile):
            db.query(owned).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        for shared, creator in ((data.ListeningLesson, data.ListeningLesson.created_by),
                                (data.GrammarQuestion, data.GrammarQuestion.created_by_user_id)):
            db.query(shared).filter(creator == current_user.id).update({creator: None}, synchronize_session=False)
        from ..models.database import Document, AuthSession
        from ..services.vector_db import chroma_service
        for document in db.query(Document).filter_by(user_id=current_user.id, scope='personal').all():
            chroma_service.delete_document(str(document.id))
            db.delete(document)
        chroma_service.delete_user(current_user.id)
        db.query(AuthSession).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        db.flush()

        # Delete user
        db.query(WeeklyLearningGoal).filter_by(user_id=current_user.id).delete(synchronize_session=False)
        avatar_media.retire_avatar(db, avatar_key)
        if actor is not None:
            accounts.record(db, actor, current_user.id if soft else None,
                            "soft_delete" if soft else "purge", reason, account_id=current_user.id,
                            previous=accounts.snapshot(current_user), state="deleted" if soft else "purged", operation_id=operation_id)
        if soft:
            accounts.erase_identity(current_user)
        else:
            db.delete(current_user)
        db.commit()
        for code in changed_rooms:
            publish_room(code)
        if avatar_key:
            avatar_media.remove_due(db, avatar_key)

        return None

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="account_cleanup_failed"
        )

