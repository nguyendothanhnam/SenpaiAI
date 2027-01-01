from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..core.timezone import app_today
from ..models.database import DailyTask, DailyTaskItem, User
from ..services.exercise_selection import record_answer
from ..services.answer_explanations import explain_daily
from ..services.daily_task_service import (
    DailyTaskError,
    ensure_daily_history,
    complete_daily_task,
    get_or_create_daily_task,
    grade_daily_answer,
    task_reward_breakdown,
    update_study_stats,
)

router = APIRouter(prefix="/daily", tags=["daily tasks"])


@router.get('/items/{item_id}/audio')
def item_audio(item_id: int, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    from ..services.daily_audio import question_audio
    return Response(question_audio(db, current_user, item_id), media_type='audio/wav',
                    headers={'Cache-Control': 'private, no-store'})


class AnswerRequest(BaseModel):
    answer: Any
    time_spent_ms: int = Field(default=0, ge=0, le=3600000)


def _raise_daily_error(exc: DailyTaskError):
    raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message,"selection_report":exc.selection_report})


def _read_task(db: Session, task: DailyTask, supports_listening=False, language='vi') -> dict[str, Any]:
    items = db.query(DailyTaskItem).filter(DailyTaskItem.daily_task_id == task.id).order_by(DailyTaskItem.position).all()
    answered = sum(item.answered_at is not None for item in items)
    result_items = []
    for item in items:
        record = {
            "id": item.id,
            "position": item.position,
            "item_type": item.item_type,
            "question_type": item.question_type,
            "payload": item.payload,
            "answered": item.answered_at is not None,
        }
        if item.item_type=='listening' and not supports_listening:
            # Older clients have no audio renderer. Project the same persisted
            # item as a reading MCQ, preserving its ID, grading and rewards.
            from ..services.daily_listening import legacy_reading_prompt
            record.update(item_type='vocab',question_type='vocab_meaning',compatibility_mode='reading',
                payload={**(item.payload or {}),'prompt':legacy_reading_prompt(language,(item.answer_key or {}).get('legacy_reading_text',''))})
        if item.answered_at is not None:
            key = item.answer_key or {}
            record.update({
                "user_answer": item.user_answer,
                "is_correct": item.is_correct,
                "correct_answer": None if item.item_type == "flashcard" else key.get("correct_answer"),
                "explanation": key.get("explanation", ""),
                "examples": key.get("examples", []),
                "explanation_details": explain_daily(db, item, item.user_answer, item.is_correct),
            })
        result_items.append(record)
    from collections import Counter
    from ..core.rewards_config import DAILY_ITEM_COUNT
    response = {
        "selection_report": {"requested": DAILY_ITEM_COUNT, "available": len(items), "shortfall": max(0, DAILY_ITEM_COUNT-len(items)),
            "reasons": ["bank_exhausted"] if len(items)<DAILY_ITEM_COUNT else [],
            "composition": dict(Counter("reading" if item.question_type == "reading_comprehension" else item.item_type for item in items))},
        "task_id": task.id,
        "date": task.task_date.isoformat(),
        "status": task.status,
        "items": result_items,
        "progress": {
            "total_items": task.total_items,
            "answered_items": answered,
            "correct_count": task.correct_count,
            "all_answered": answered == task.total_items,
        },
    }
    if task.status == "completed":
        response["reward"] = {
            "points_awarded": task.points_awarded,
            "breakdown": task_reward_breakdown(db, task),
            "streak": task.streak_after,
        }
    return response


@router.get("/today")
def get_today(current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db), supports_listening:bool=Query(False)):
    today = app_today()
    task = db.query(DailyTask).filter(DailyTask.user_id == current_user.id, DailyTask.task_date == today).first()
    if task is None:
        try:
            task, created = get_or_create_daily_task(db, current_user.id, today, current_user.current_jlpt_level or "N5")
            if created:
                db.commit()
                db.refresh(task)
        except DailyTaskError as exc:
            db.rollback()
            _raise_daily_error(exc)
        except IntegrityError:
            db.rollback()
            task = db.query(DailyTask).filter(DailyTask.user_id == current_user.id, DailyTask.task_date == today).first()
            if task is None:
                raise HTTPException(status_code=409, detail={"code": "task_creation_conflict", "message": "Không thể tạo nhiệm vụ, vui lòng thử lại."})
    if ensure_daily_history(db, task):
        db.commit()
    return _read_task(db, task,supports_listening is True,current_user.ui_language or 'vi')


@router.post("/items/{item_id}/answer")
def answer_item(item_id: int, payload: AnswerRequest, current_user: User = Depends(get_current_active_user),
                db: Session = Depends(get_db)):
    db.query(User.id).filter_by(id=current_user.id).with_for_update().one()
    joined = db.query(DailyTaskItem, DailyTask).join(DailyTask, DailyTask.id == DailyTaskItem.daily_task_id).filter(
        DailyTaskItem.id == item_id, DailyTask.user_id == current_user.id,
    ).first()
    if joined is None:
        raise HTTPException(status_code=404, detail={"code": "daily_task_not_found", "message": "Nhiệm vụ không tồn tại"})
    item, task_snapshot = joined
    task = db.query(DailyTask).filter(DailyTask.id == task_snapshot.id, DailyTask.user_id == current_user.id).with_for_update().first()
    if task is None:
        raise HTTPException(status_code=404, detail={"code": "daily_task_not_found", "message": "Nhiệm vụ không tồn tại"})
    if task.task_date != app_today():
        raise HTTPException(status_code=409, detail={"code": "task_expired", "message": "Nhiệm vụ này đã hết hạn."})
    if task.status != "in_progress":
        raise HTTPException(status_code=409, detail={"code": "task_completed", "message": "Nhiệm vụ đã hoàn thành"})
    item = db.query(DailyTaskItem).filter(DailyTaskItem.id == item_id, DailyTaskItem.daily_task_id == task.id).with_for_update().first()
    if item is None:
        raise HTTPException(status_code=404, detail={"code": "daily_item_not_found", "message": "Mục nhiệm vụ không tồn tại"})
    if item.answered_at is not None:
        raise HTTPException(status_code=409, detail={"code": "item_already_answered", "message": "Bạn đã trả lời mục này rồi"})

    ensure_daily_history(db, task)
    is_correct = grade_daily_answer(item.item_type, item.question_type, payload.answer, item.answer_key or {})
    now = datetime.now(timezone.utc)
    item.user_answer = payload.answer
    item.is_correct = is_correct
    item.time_spent_ms = payload.time_spent_ms
    item.answered_at = now
    if item.item_type != "flashcard" and is_correct:
        task.correct_count = (task.correct_count or 0) + 1
    update_study_stats(db, current_user.id, item, is_correct, now)
    record_answer(db, current_user.id, "vocab" if item.item_type == "flashcard" else item.item_type,
                  item.source_id, "daily", str(task.id), is_correct, now=now)
    db.flush()
    unanswered = db.query(DailyTaskItem.id).filter(
        DailyTaskItem.daily_task_id == task.id, DailyTaskItem.answered_at.is_(None),
    ).count()
    key = item.answer_key or {}
    response = {
        "is_correct": is_correct,
        "correct_answer": None if item.item_type == "flashcard" else key.get("correct_answer"),
        "explanation": key.get("explanation", ""),
        "all_answered": unanswered == 0,
        "explanation_details": explain_daily(db, item, payload.answer, is_correct),
    }
    if key.get("examples"):
        response["examples"] = key["examples"]
    db.commit()
    return response


@router.post("/complete")
def complete_today(current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    today = app_today()
    task = db.query(DailyTask).filter(DailyTask.user_id == current_user.id, DailyTask.task_date == today).with_for_update().first()
    if task is None:
        raise HTTPException(status_code=404, detail={"code": "daily_task_not_found", "message": "Chưa có nhiệm vụ hôm nay"})
    if task.task_date != today:
        raise HTTPException(status_code=409, detail={"code": "task_expired", "message": "Nhiệm vụ này đã hết hạn."})
    try:
        result = complete_daily_task(db, task, current_user.id, today)
        db.commit()
        return result
    except DailyTaskError as exc:
        db.rollback()
        _raise_daily_error(exc)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.get("/history")
def get_history(days: int = Query(default=30, ge=1, le=365), current_user: User = Depends(get_current_active_user),
                db: Session = Depends(get_db)):
    today = app_today()
    since = today - timedelta(days=days - 1)
    rows = db.query(DailyTask).filter(
        DailyTask.user_id == current_user.id,
        DailyTask.task_date >= since,
        DailyTask.task_date <= today,
        DailyTask.status == "completed",
    ).order_by(DailyTask.task_date.desc()).all()
    return [{"date": row.task_date.isoformat(), "points_awarded": row.points_awarded,
             "streak": row.streak_after, "correct_count": row.correct_count,
             "total_items": row.total_items} for row in rows]
