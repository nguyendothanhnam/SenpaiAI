from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..services.answer_explanations import explain_grammar
from ..models.database import Document, GrammarPracticeAttempt, GrammarQuestion, GrammarRule, GrammarGeneratedSet, LearningSession, User
from ..services.grammar_practice_service import (
    QUESTION_TYPES, grade_answer, public_question,
)
from ..services.exercise_selection import record_answer, record_served, select_for_user

router = APIRouter(prefix="/grammar-practice", tags=["grammar practice"])
LEVELS = {"N5", "N4", "N3", "N2", "N1"}


class SessionRequest(BaseModel):
    jlpt_level: str
    grammar_rule_id: Optional[int] = None
    question_types: List[str] = Field(min_length=1)
    count: int = Field(ge=1, le=50)
    generated_set_id: Optional[int] = None
    mode: Literal["bank", "ai", "mixed"] = "bank"
    question_ids: Optional[List[int]] = None


class AnswerRequest(BaseModel):
    question_id: int
    answer: Any
    time_spent_ms: int = Field(default=0, ge=0, le=3600000)


class GenerateRequest(BaseModel):
    jlpt_level: str
    grammar_rule_id: int
    question_type: str
    count: int = Field(ge=1, le=50)


class LibraryGenerateRequest(BaseModel):
    document_id: int
    jlpt_level: str
    question_type: str
    count: int = Field(ge=1, le=50)


def _validate_level(level: str) -> None:
    if level not in LEVELS:
        raise HTTPException(422, "jlpt_level must be N5, N4, N3, N2, or N1")


def _accessible_document(db: Session, document_id: int, user_id=None) -> Document:
    """Central access check for Library documents; extend here if visibility rules are added."""
    from ..services.library_service import library_service
    document = library_service.get_document(db, document_id, user_id=user_id)
    if not document:
        raise HTTPException(404, "Library document not found")
    return document


async def _ai_questions(db, user_id, level, rule, kind, count):
    from ..services.grammar_generation import generate_batch
    return await generate_batch(db,user_id,level,kind,count,rule=rule)


@router.get("/patterns")
async def get_patterns(jlpt_level: str = Query(...), current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _validate_level(jlpt_level)
    rules = db.query(GrammarRule).filter(GrammarRule.jlpt_level == jlpt_level).order_by(GrammarRule.id).all()
    rows = db.query(GrammarQuestion.grammar_rule_id, GrammarQuestion.question_type, func.count(GrammarQuestion.id)).filter(
        GrammarQuestion.jlpt_level == jlpt_level, GrammarQuestion.is_active.is_(True),
        or_(GrammarQuestion.source.in_(["seed", "manual"]), GrammarQuestion.created_by_user_id == current_user.id)
    ).group_by(GrammarQuestion.grammar_rule_id, GrammarQuestion.question_type).all()
    counts: Dict[Optional[int], Dict[str, int]] = {}
    for rule_id, kind, count in rows:
        counts.setdefault(rule_id, {})[kind] = count
    return {"jlpt_level": jlpt_level, "patterns": [
        {"id": r.id, "rule_name": r.rule_name, "japanese_pattern": r.japanese_pattern,
         "meaning": r.meaning, "usage_notes": r.usage_notes,
         "question_counts": {kind: counts.get(r.id, {}).get(kind, 0) for kind in sorted(QUESTION_TYPES)}}
        for r in rules
    ]}


@router.post("/sessions")
async def create_session(body: SessionRequest, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _validate_level(body.jlpt_level)
    if not set(body.question_types) <= QUESTION_TYPES:
        raise HTTPException(422, "Unsupported question type")
    if body.grammar_rule_id is not None and not db.query(GrammarRule.id).filter(GrammarRule.id == body.grammar_rule_id, GrammarRule.jlpt_level == body.jlpt_level).first():
        raise HTTPException(404, "Grammar pattern not found")
    ids = body.question_ids
    saved_set = None
    if body.generated_set_id is not None:
        saved_set = _owned_set(db,body.generated_set_id,current_user.id)
        ids = saved_set.question_ids
    constraints = {"question_types":body.question_types,"grammar_rule_id":body.grammar_rule_id,"question_ids":ids}
    if body.mode == 'ai': constraints['ai_user_id'] = current_user.id
    elif body.mode == 'bank' and ids is None: constraints['source_mode'] = 'bank'
    selection = select_for_user(db,current_user.id,body.jlpt_level,'grammar',body.count,'grammar',constraints)
    generation = None
    policy_error = None
    if body.mode in ('ai','mixed') and ids is None and (body.mode == 'ai' or len(selection.items)<body.count):
        from ..services.grammar_generation import generate_many
        from ..services.ai_quota import AiPolicyError
        rules = db.query(GrammarRule).filter(GrammarRule.jlpt_level==body.jlpt_level)
        if body.grammar_rule_id: rules=rules.filter(GrammarRule.id==body.grammar_rule_id)
        rules = rules.order_by(GrammarRule.id).all()
        target = body.count if body.mode=='ai' else body.count-len(selection.items)
        if rules:
            try:
                generation = await generate_many(db,current_user.id,body.jlpt_level,body.question_types,target,
                                                 rules=rules,allow_bank=True)
            except AiPolicyError as error:
                if not error.fallback:
                    raise
                policy_error = error
        else:
            generation = {'requested':target,'saved':0,'rejected':target,'question_ids':[],
                'error_code':'no_rule','rejections':[{'index':i+1,'code':'no_rule'} for i in range(target)]}
        selection = select_for_user(db,current_user.id,body.jlpt_level,'grammar',body.count,'grammar',constraints)
    fallback = False
    if body.mode in ('ai','mixed') and ids is None and len(selection.items)<body.count:
        fallback = True
        constraints.pop('ai_user_id',None)
        selection = select_for_user(db,current_user.id,body.jlpt_level,'grammar',body.count,'grammar',constraints)
    report = selection.report()
    if report['shortfall'] and (body.grammar_rule_id or ids is not None or len(set(body.question_types))<len(QUESTION_TYPES)):
        report['reasons'].append('filtered_pool')
    if fallback: report['reasons'].append('ai_fallback')
    if not selection.items:
        if policy_error:
            raise policy_error
        raise HTTPException(404,detail={'code':'grammar_no_questions','selection_report':report,'generation':generation})
    if policy_error:
        from ..services.ai_gateway import use_fallback
        code = use_fallback(policy_error)
        generation = {'requested':target,'saved':0,'rejected':target,'question_ids':[],'error_code':code,
                      'rejections':[{'index':i+1,'code':code} for i in range(target)]}
    selected = [item.value for item in selection.items]
    import random
    session = LearningSession(user_id=current_user.id,session_type='grammar',
        topic='grammar_practice:'+','.join(str(q.id) for q in selected),difficulty_level=body.jlpt_level,
        questions_answered=0,correct_answers=0)
    db.add(session);db.flush()
    public = [{**public_question(item.value,item.value.grammar_rule,random.Random(f'{session.id}:{item.source_id}')),
               'selection':selection.metadata(item)} for item in selection.items]
    session.practice_metadata = {'selection_report':report,'generation':generation,'fallback_to_bank':fallback,
        'public_questions':public,'answer_keys':{str(q.id):{'correct_answer':q.correct_answer,
            'accepted_answers':q.accepted_answers,'explanation_vi':q.explanation_vi,'examples':q.examples} for q in selected}}
    if saved_set is None and generation and generation.get('set_id'):
        saved_set=db.get(GrammarGeneratedSet,generation['set_id'])
    if saved_set: saved_set.last_session_id=session.id
    record_served(db,current_user.id,selection,'grammar',str(session.id))
    db.commit()
    return {'session_id':session.id,'questions':public,'selection_report':report,'generation':generation,
        'fallback_to_bank':fallback,'generated_set_id':saved_set.id if saved_set else None,
        'message':f"{len(selected)}/{body.count}" if len(selected)<body.count else None}


def _owned_session(db: Session, session_id: int, user_id: int) -> LearningSession:
    db.query(User.id).filter_by(id=user_id).with_for_update().one()
    session = db.query(LearningSession).filter(LearningSession.id == session_id, LearningSession.user_id == user_id, LearningSession.session_type == "grammar").with_for_update().first()
    if not session:
        raise HTTPException(404, "Grammar practice session not found")
    return session


@router.post("/sessions/{session_id}/answer")
async def answer_question(session_id: int, body: AnswerRequest, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    session = _owned_session(db, session_id, current_user.id)
    if session.completed_at:
        raise HTTPException(409, "Session is already finished")
    selected_ids = set((session.topic or "").partition(":")[2].split(","))
    if str(body.question_id) not in selected_ids:
        raise HTTPException(404, "Question is not part of this session")
    if db.query(GrammarPracticeAttempt.id).filter(GrammarPracticeAttempt.learning_session_id == session.id, GrammarPracticeAttempt.question_id == body.question_id).first():
        raise HTTPException(409, "Question already answered in this session")
    question = db.query(GrammarQuestion).options(joinedload(GrammarQuestion.grammar_rule)).filter(
        GrammarQuestion.id == body.question_id, GrammarQuestion.is_active.is_(True),
        or_(GrammarQuestion.source.in_(['seed','manual']),GrammarQuestion.created_by_user_id==current_user.id)).first()
    if not question:
        raise HTTPException(404, "Question not found")
    # Membership is the server-persisted ID list; fallback questions retain their real level.
    key = (session.practice_metadata or {}).get('answer_keys',{}).get(str(question.id),{})
    is_correct = grade_answer(question.question_type, body.answer, key.get('correct_answer',question.correct_answer), key.get('accepted_answers',question.accepted_answers))
    attempt = GrammarPracticeAttempt(
        user_id=current_user.id, learning_session_id=session.id, question_id=question.id,
        grammar_rule_id=question.grammar_rule_id, jlpt_level=question.jlpt_level,
        question_type=question.question_type, user_answer=body.answer, is_correct=is_correct,
        time_spent_ms=body.time_spent_ms,
    )
    db.add(attempt)
    session.questions_answered = (session.questions_answered or 0) + 1
    session.correct_answers = (session.correct_answers or 0) + int(is_correct)
    record_answer(db, current_user.id, "grammar", str(question.id), "grammar", str(session.id), is_correct)
    db.commit()
    return _answer_data(db,question,body.answer,is_correct,key)


@router.post("/sessions/{session_id}/finish")
async def finish_session(session_id: int, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    session = _owned_session(db, session_id, current_user.id)
    now = datetime.now(timezone.utc)
    if not session.completed_at:
        session.completed_at = now
        session.duration_minutes = max(0, int((now - session.created_at.replace(tzinfo=timezone.utc)).total_seconds() // 60)) if session.created_at else 0
        db.commit()
    attempts = db.query(GrammarPracticeAttempt).filter(GrammarPracticeAttempt.learning_session_id == session.id).all()
    by_rule: Dict[str, Dict[str, int]] = {}
    wrong = []
    for attempt in attempts:
        key = str(attempt.grammar_rule_id or "unknown")
        item = by_rule.setdefault(key, {"grammar_rule_id": attempt.grammar_rule_id, "rule_name": attempt.grammar_rule.rule_name if attempt.grammar_rule else None, "questions": 0, "correct": 0})
        item["questions"] += 1
        item["correct"] += int(attempt.is_correct)
        if not attempt.is_correct and attempt.question_id:
            wrong.append(attempt.question_id)
    seconds = max(0, int((session.completed_at.replace(tzinfo=timezone.utc) - session.created_at.replace(tzinfo=timezone.utc)).total_seconds())) if session.created_at else 0
    return {"score": session.correct_answers or 0, "total": session.questions_answered or 0,
            "duration_seconds": seconds, "by_rule": list(by_rule.values()), "wrong_question_ids": wrong}


@router.get("/stats")
async def get_stats(current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(days=7)
    attempts = db.query(GrammarPracticeAttempt).filter(GrammarPracticeAttempt.user_id == current_user.id).all()
    by_level: Dict[str, Dict[str, int]] = {}
    by_rule: Dict[int, Dict[str, Any]] = {}
    activity: Dict[str, Dict[str, int]] = {}
    for a in attempts:
        level = by_level.setdefault(a.jlpt_level, {"total": 0, "correct": 0})
        level["total"] += 1
        level["correct"] += int(a.is_correct)
        if a.grammar_rule_id:
            rule = by_rule.setdefault(a.grammar_rule_id, {"grammar_rule_id": a.grammar_rule_id, "total": 0, "correct": 0})
            rule["total"] += 1
            rule["correct"] += int(a.is_correct)
        if a.created_at and a.created_at.replace(tzinfo=timezone.utc) >= since:
            day = a.created_at.date().isoformat()
            d = activity.setdefault(day, {"total": 0, "correct": 0})
            d["total"] += 1
            d["correct"] += int(a.is_correct)
    for values in by_rule.values():
        values["accuracy"] = round(values["correct"] / values["total"], 4) if values["total"] else 0
    ids = list(by_rule)
    rules = {r.id: r.rule_name for r in db.query(GrammarRule).filter(GrammarRule.id.in_(ids or [-1])).all()}
    for rid, values in by_rule.items():
        values["rule_name"] = rules.get(rid)
    weak = sorted((v for v in by_rule.values() if v["total"] >= 2), key=lambda x: (x["accuracy"], -x["total"]))[:5]
    for values in by_level.values():
        values["accuracy"] = round(values["correct"] / values["total"], 4) if values["total"] else 0
    return {"by_jlpt": by_level, "by_pattern": list(by_rule.values()), "weak_patterns": weak,
            "activity_7_days": [{"date": day, **activity.get(day, {"total": 0, "correct": 0})} for day in [(datetime.now(timezone.utc).date() - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]]}


@router.post("/generate")
async def generate_questions(body: GenerateRequest, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _validate_level(body.jlpt_level)
    if body.question_type not in QUESTION_TYPES:
        raise HTTPException(422, "Unsupported question_type")
    rule = db.query(GrammarRule).filter(GrammarRule.id == body.grammar_rule_id, GrammarRule.jlpt_level == body.jlpt_level).first()
    if not rule:
        raise HTTPException(404, "Grammar pattern not found")
    from ..services.grammar_generation import generate_many
    result = await generate_many(db,current_user.id,body.jlpt_level,[body.question_type],body.count,rules=[rule])
    db.commit()
    return result


@router.post("/from-library")
async def generate_questions_from_library(body: LibraryGenerateRequest, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    db.query(User.id).filter_by(id=current_user.id).with_for_update().one()
    _validate_level(body.jlpt_level)
    if body.question_type not in QUESTION_TYPES:
        raise HTTPException(422, "Unsupported question_type")
    document = _accessible_document(db, body.document_id, current_user.id)
    level = document.jlpt_level or body.jlpt_level
    _validate_level(level)

    from ..services.grammar_generation import generate_many
    result = await generate_many(db,current_user.id,level,[body.question_type],body.count,document=document)
    db.commit()
    return result


def _answer_data(db, question, answer, correct, key=None):
    key=key or {}
    details=explain_grammar(question,answer,correct,db=db)
    details.update(correct_answer=key.get('correct_answer',question.correct_answer),reason=key.get('explanation_vi',question.explanation_vi),examples=key.get('examples',question.examples) or [])
    return {'is_correct':correct,'correct_answer':details['correct_answer'],
        'accepted_answers':key.get('accepted_answers',question.accepted_answers) or [],
        'explanation_vi':details['reason'],'examples':details['examples'],'explanation_details':details,'user_answer':answer}


@router.get('/sessions/{session_id}')
def resume_session(session_id: int,current_user: User=Depends(get_current_active_user),db: Session=Depends(get_db)):
    session=_owned_session(db,session_id,current_user.id)
    ids=[int(value) for value in (session.topic or '').partition(':')[2].split(',') if value.isdigit()]
    questions={q.id:q for q in db.query(GrammarQuestion).filter(GrammarQuestion.id.in_(ids),
        or_(GrammarQuestion.source.in_(['seed','manual']),GrammarQuestion.created_by_user_id==current_user.id)).all()}
    metadata=session.practice_metadata or {}
    public=[row for row in metadata['public_questions'] if row['id'] in questions] if metadata.get('public_questions') else [public_question(questions[qid],questions[qid].grammar_rule) for qid in ids if qid in questions]
    answers={str(row.question_id):_answer_data(db,questions[row.question_id],row.user_answer,row.is_correct,
        metadata.get('answer_keys',{}).get(str(row.question_id))) for row in db.query(GrammarPracticeAttempt).filter_by(learning_session_id=session.id)
        if row.question_id in questions}
    return {'session_id':session.id,'questions':public,'answers':answers,'completed':session.completed_at is not None,
        'selection_report':metadata.get('selection_report'),'generation':metadata.get('generation'),
        'fallback_to_bank':metadata.get('fallback_to_bank',False)}


def _owned_set(db,set_id,user_id):
    row=db.query(GrammarGeneratedSet).filter_by(id=set_id,user_id=user_id).first()
    if not row: raise HTTPException(404,'grammar_set_not_found')
    return row


@router.get('/sets')
def list_generated_sets(limit:int=Query(20,ge=1,le=50),offset:int=Query(0,ge=0),current_user:User=Depends(get_current_active_user),db:Session=Depends(get_db)):
    query=db.query(GrammarGeneratedSet).filter_by(user_id=current_user.id)
    rows=query.order_by(GrammarGeneratedSet.id.desc()).offset(offset).limit(limit).all()
    items=[]
    for row in rows:
        last=db.get(LearningSession,row.last_session_id) if row.last_session_id else None
        items.append({'id':row.id,'title':row.title,'jlpt_level':row.jlpt_level,'question_ids':row.question_ids,
            'question_types':row.question_types,'count':len(row.question_ids),'report':row.report,'created_at':row.created_at,
            'resume_session_id':last.id if last and last.user_id==current_user.id and not last.completed_at else None})
    return {'items':items,'total':query.count(),'limit':limit,'offset':offset}


class RenameSet(BaseModel):
    title:str=Field(min_length=1,max_length=120)


@router.put('/sets/{set_id}')
def rename_generated_set(set_id:int,body:RenameSet,current_user:User=Depends(get_current_active_user),db:Session=Depends(get_db)):
    row=_owned_set(db,set_id,current_user.id)
    if not body.title.strip(): raise HTTPException(422,'grammar_set_name_required')
    row.title=body.title.strip();db.commit();return {'id':row.id,'title':row.title}


@router.delete('/sets/{set_id}',status_code=204)
def delete_generated_set(set_id:int,current_user:User=Depends(get_current_active_user),db:Session=Depends(get_db)):
    row=_owned_set(db,set_id,current_user.id);db.delete(row);db.commit()
