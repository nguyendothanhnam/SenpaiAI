"""Detailed validation and bounded, owner-scoped generation; no raw provider errors in UI."""
import asyncio
import json
import re
import time
from datetime import datetime, timedelta, timezone
from sqlalchemy import func, or_
from ..core.config import settings
from ..models.database import GrammarQuestion, GrammarGeneratedSet, User
from .grammar_practice_service import GeneratedQuestion, is_duplicate_question
from .exercise_content import grammar_content, similar_content
from .exercise_catalog import lock_question_bank
from .ai_gateway import use_fallback
from .ai_quota import AiPolicyError


def parse_detailed(raw, level, kind):
    text = re.sub(r'^```(?:json)?\s*|\s*```$', '', (raw or '').strip(), flags=re.I)
    try:
        try: value = json.loads(text)
        except ValueError:
            positions = [pos for pos in (text.find('{'), text.find('[')) if pos >= 0]
            value, _ = json.JSONDecoder().raw_decode(text[min(positions):])
    except (ValueError, TypeError):
        return [], [{'index': 1, 'code': 'invalid_json'}]
    rows = value.get('questions', []) if isinstance(value, dict) else value
    if not isinstance(rows, list) or not rows:
        return [], [{'index': 1, 'code': 'invalid_format'}]
    valid, issues = [], []
    for index, original in enumerate(rows[:50], 1):
        item = dict(original) if isinstance(original, dict) else original
        code = None
        if isinstance(item, dict):
            item.setdefault('jlpt_level', level); item.setdefault('question_type', kind)
            if item.get('jlpt_level') != level: code = 'wrong_level'
            elif item.get('question_type') != kind: code = 'wrong_type'
            elif 'correct_answer' not in item or item['correct_answer'] is None: code = 'missing_answer'
            elif not str(item.get('explanation_vi') or '').strip(): code = 'missing_explanation'
        if not code:
            try: valid.append((index, GeneratedQuestion.model_validate(item)))
            except (ValueError, TypeError): code = 'invalid_format'
        if code:
            issues.append({'index': index, 'code': code, 'prompt': str(item.get('prompt', ''))[:160] if isinstance(item, dict) else ''})
    return valid, issues


def output_schema(level, kind, count):
    item = GeneratedQuestion.model_json_schema()
    item['properties']['jlpt_level'] = {'type':'string','enum':[level]}
    item['properties']['question_type'] = {'type':'string','enum':[kind]}
    return {'type':'object','required':['questions'],'properties':{'questions':{'type':'array','minItems':1,'maxItems':count,'items':item}}}


def hourly_remaining(db, user_id):
    used = db.query(func.count(GrammarQuestion.id)).filter(GrammarQuestion.source=='ai',
        GrammarQuestion.created_by_user_id==user_id,
        GrammarQuestion.created_at>=datetime.now(timezone.utc)-timedelta(hours=1)).scalar() or 0
    return max(0, settings.grammar_ai_hourly_limit-used)


async def collect_batch(level, kind, allowed, rule, document, timeout):
    from .grammar_practice_service import generate_raw_questions, generate_raw_questions_from_document
    try:
        work = generate_raw_questions_from_document(level,kind,allowed,document.content[:6000]) if document else generate_raw_questions(level,rule.rule_name,kind,allowed)
        raw = await asyncio.wait_for(work, timeout=timeout or min(30,settings.grammar_ai_timeout_seconds))
    except AiPolicyError as exc:
        return None, exc
    except (asyncio.TimeoutError, TimeoutError):
        return None, "ai_timeout"
    except Exception:
        return None, "ai_unavailable"
    return raw, None


def lock_generation(db, user_id):
    if db.get_bind().dialect.name == "sqlite":
        from .ai_quota import account_lock
        account_lock(db, user_id)
    else:
        db.query(User.id).filter_by(id=user_id).with_for_update(key_share=True).one()


def save_batch(db, user_id, level, kind, count, allowed, raw, rule, document):
    issues = [{'index': i + 1, 'code': 'rate_limit'} for i in range(allowed, count)]
    if not allowed:
        return {'requested':count,'saved':0,'rejected':count,'limited':True,'question_ids':[],'rejections':issues}
    candidates, invalid = parse_detailed(raw,level,kind)
    invalid = [issue for issue in invalid if issue['index'] <= allowed]
    issues.extend(invalid)
    lock_question_bank(db)
    # The existing database has a global (type, prompt) uniqueness constraint.
    # Check collisions without exposing another owner's questions in the response.
    existing = db.query(GrammarQuestion).all()
    keys = [(q.prompt,q.question_type) for q in existing]
    content = [grammar_content(q) for q in existing]
    ids = []
    handled = {issue['index'] for issue in invalid}
    for index,candidate in candidates:
        if index > allowed: continue
        handled.add(index)
        if is_duplicate_question(candidate.prompt,kind,keys) or any(similar_content(grammar_content(candidate),old) for old in content):
            issues.append({'index':index,'code':'duplicate','prompt':candidate.prompt[:160]});continue
        question = GrammarQuestion(grammar_rule_id=rule.id if rule else None, jlpt_level=level,question_type=kind,
            prompt=candidate.prompt,payload=candidate.payload,correct_answer=candidate.correct_answer,
            accepted_answers=candidate.accepted_answers,explanation_vi=candidate.explanation_vi,examples=candidate.examples,
            source='ai',created_by_user_id=user_id,source_document_id=document.id if document else None,is_active=True)
        db.add(question);db.flush();ids.append(question.id)
        keys.append((candidate.prompt,kind));content.append(grammar_content(candidate))
    for index in range(1,allowed+1):
        if index not in handled: issues.append({'index':index,'code':'not_returned'})
    return {'requested':count,'saved':len(ids),'rejected':len(issues),'limited':allowed<count,
            'question_ids':ids,'rejections':issues}


async def generate_batch(db, user_id, level, kind, count, rule=None, document=None, timeout=None):
    allowed = min(count, hourly_remaining(db, user_id))
    if allowed:
        raw, error = await collect_batch(level, kind, allowed, rule, document, timeout)
        if error:
            code = use_fallback(error) if isinstance(error, AiPolicyError) else error
            return {'requested':count,'saved':0,'rejected':count,'limited':False,'question_ids':[],
                    'error_code':code,'rejections':[{'index':i+1,'code':code} for i in range(count)]}
        lock_generation(db, user_id)
        allowed = min(allowed, hourly_remaining(db, user_id))
    else:
        raw = None
    return save_batch(db, user_id, level, kind, count, allowed, raw, rule, document)


def save_set(db,user_id,level,ids,types,report,title=None):
    if not ids:return None
    row=GrammarGeneratedSet(user_id=user_id,title=(title or f'AI · {level}')[:120],jlpt_level=level,
        question_ids=ids,question_types=types,report=report)
    db.add(row);db.flush();return row


async def generate_many(db,user_id,level,kinds,count,rules=(),document=None,title=None, *, allow_bank=False):
    deadline=time.monotonic()+settings.grammar_ai_timeout_seconds
    ids,issues=[],[]
    error_code=None;limited=False
    pending = []
    capacity = hourly_remaining(db, user_id)
    # Bound work by requested slots, not by saved count: repeated rejections cannot loop forever.
    for offset in range(0,count,5):
        batch=min(5,count-offset);remaining=deadline-time.monotonic()
        if remaining<=0:
            issues.extend({'index':i+1,'code':'ai_timeout'} for i in range(offset,count));error_code='ai_timeout';break
        kind=kinds[(offset//5)%len(kinds)]
        rule=rules[(offset//5)%len(rules)] if rules else None
        allowed = min(batch, capacity)
        if not allowed:
            limited = True
            issues.extend({'index':i+1,'code':'rate_limit'} for i in range(offset,count))
            break
        raw,error = await collect_batch(level,kind,allowed,rule,document,min(30,remaining))
        if error:
            if isinstance(error, AiPolicyError) and (not allow_bank or not pending):
                raise error
            error_code = use_fallback(error) if isinstance(error, AiPolicyError) else error
            issues.extend({'index':i+1,'code':error_code} for i in range(offset,count))
            break
        pending.append((offset, batch, allowed, kind, rule, raw))
        capacity -= min(allowed, len(parse_detailed(raw, level, kind)[0]))
        if allowed < batch:
            limited = True
            issues.extend({'index':i+1,'code':'rate_limit'} for i in range(offset+batch,count))
            break
    # All model attempts settle before this transaction writes generated rows.
    if pending:
        lock_generation(db, user_id)
    for offset, batch, allowed, kind, rule, raw in pending:
        result = save_batch(db,user_id,level,kind,batch,min(allowed,hourly_remaining(db,user_id)),raw,rule,document)
        ids.extend(result['question_ids']);issues.extend({**issue,'index':offset+issue['index']} for issue in result['rejections'])
        limited=limited or result['limited']
    report={'requested':count,'saved':len(ids),'rejected':len(issues),'question_ids':ids,
        'rejections':issues,'limited':limited,'error_code':error_code}
    row=save_set(db,user_id,level,ids,kinds,report,title)
    report['set_id']=row.id if row else None
    return report
