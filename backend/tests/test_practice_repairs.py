import asyncio
import json
import importlib.util
from pathlib import Path
import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from test_exercise_selection import context, add_questions, start
from app.core.auth import get_current_active_user
from app.models.database import GrammarQuestion, GrammarRule, GrammarLesson, GrammarGeneratedSet, LearningSession
from app.services.grammar_generation import parse_detailed
from app.services import grammar_practice_service as provider


def test_five_questions_and_explicit_shortfall(context):
    db,user,other,client,app=context
    add_questions(db,3)
    response=start(client)
    assert len(response['questions'])==3
    report=response['selection_report']
    assert (report['requested'],report['available'],report['shortfall'])==(5,3,2)
    assert 'bank_exhausted' in report['reasons']


@pytest.mark.parametrize('count',[0,51,-1,1.5])
def test_count_limits(context,count):
    client=context[3]
    assert client.post('/api/grammar-practice/sessions',json={'jlpt_level':'N5','question_types':['fill_blank'],'count':count}).status_code==422


def test_one_and_fifty_are_accepted(context):
    db,user,other,client,app=context;add_questions(db,60)
    for count in [1,5,50]:
        result=client.post('/api/grammar-practice/sessions',json={'jlpt_level':'N5','question_types':['fill_blank'],'count':count}).json()
        assert len(result['questions'])==count
        assert len({q['id'] for q in result['questions']})==count


def test_bank_ownership_and_frozen_review(context):
    db,user,other,client,app=context;add_questions(db,6)
    private=db.query(GrammarQuestion).first();private.source='ai';private.created_by_user_id=other.id;db.commit()
    created=start(client)
    assert private.id not in [q['id'] for q in created['questions']]
    q=created['questions'][0];path=f"/api/grammar-practice/sessions/{created['session_id']}"
    assert 'correct_answer' not in json.dumps(client.get(path).json())
    answer=client.post(path+'/answer',json={'question_id':q['id'],'answer':'は'})
    assert answer.status_code==200
    assert client.post(path+'/answer',json={'question_id':q['id'],'answer':'が'}).status_code==409
    resumed=client.get(path).json();assert str(q['id']) in resumed['answers']
    assert db.get(LearningSession,created['session_id']).questions_answered==1
    app.dependency_overrides[get_current_active_user]=lambda:other
    assert client.get(path).status_code==404


@pytest.mark.parametrize('failure',[RuntimeError('provider unavailable'),asyncio.TimeoutError()])
def test_ai_errors_return_bank_session(context,monkeypatch,failure):
    db,user,other,client,app=context;add_questions(db,8)
    async def fail(*args,**kwargs):raise failure
    monkeypatch.setattr(provider,'generate_raw_questions',fail)
    result=client.post('/api/grammar-practice/sessions',json={'jlpt_level':'N5','question_types':['fill_blank'],'count':5,'mode':'ai'})
    assert result.status_code==200,result.text
    data=result.json();assert len(data['questions'])==5 and data['fallback_to_bank']
    assert data['generation']['error_code'] in ['ai_timeout','ai_unavailable']
    assert len(data['generation']['rejections'])==5


def test_detailed_validation_reasons():
    raw=json.dumps({'questions':[
        {'jlpt_level':'N1'}, {'question_type':'reorder'}, {},
        {'correct_answer':True}, {'correct_answer':True,'explanation_vi':'why','payload':{}},
    ]})
    valid,issues=parse_detailed(raw,'N5','true_false')
    assert not valid
    assert [r['code'] for r in issues]==['wrong_level','wrong_type','missing_answer','missing_explanation','invalid_format']


def test_saved_sets_rename_resume_replay_delete_and_isolation(context,monkeypatch):
    db,user,other,client,app=context
    rule=GrammarRule(rule_name='test',japanese_pattern='test',meaning='test',jlpt_level='N5');db.add(rule);db.commit()
    async def generate(*args,**kwargs):
        return json.dumps({'questions':[{'prompt':'Practice unique','payload':{'statement':'私は学生です。'},'correct_answer':True,'explanation_vi':'Đúng vì は đánh dấu chủ đề.'}]})
    monkeypatch.setattr(provider,'generate_raw_questions',generate)
    result=client.post('/api/grammar-practice/generate',json={'jlpt_level':'N5','grammar_rule_id':rule.id,'question_type':'true_false','count':1}).json()
    assert result['saved']==1,json.dumps(result)
    set_id=result['set_id']
    row=client.get('/api/grammar-practice/sets').json()['items'][0];assert row['id']==set_id
    assert client.put(f'/api/grammar-practice/sets/{set_id}',json={'title':'Ôn lần hai'}).status_code==200
    session=client.post('/api/grammar-practice/sessions',json={'jlpt_level':'N5','question_types':['true_false'],'count':1,'generated_set_id':set_id}).json()
    assert client.get('/api/grammar-practice/sets').json()['items'][0]['resume_session_id']==session['session_id']
    app.dependency_overrides[get_current_active_user]=lambda:other
    assert client.get('/api/grammar-practice/sets').json()['items']==[]
    assert client.delete(f'/api/grammar-practice/sets/{set_id}').status_code==404
    app.dependency_overrides[get_current_active_user]=lambda:user
    assert client.delete(f'/api/grammar-practice/sets/{set_id}').status_code==204
    assert client.get(f"/api/grammar-practice/sessions/{session['session_id']}").status_code==200


def test_exact_lesson_link_and_no_unrelated_lesson(context):
    db,user,other,client,app=context;add_questions(db,2)
    q=db.query(GrammarQuestion).first();rule=q.grammar_rule
    db.add(GrammarLesson(source_key='test',grammar_rule_id=rule.id,jlpt_level='N5',sort_order=1,formation='test',meaning='test'));db.commit()
    from app.services.answer_explanations import explain_grammar
    lesson=db.query(GrammarLesson).first()
    assert explain_grammar(q,'x',False,db)['link']==f'/grammar/lessons/{lesson.id}'
    db.delete(lesson);db.commit()
    assert explain_grammar(q,'x',False,db)['link'] is None


def test_revision_0031_repeatable_preserves_rows():
    engine=sa.create_engine('sqlite://')
    with engine.begin() as conn:
        conn.execute(sa.text('CREATE TABLE users (id INTEGER PRIMARY KEY)'))
        conn.execute(sa.text('CREATE TABLE learning_sessions (id INTEGER PRIMARY KEY)'))
        conn.execute(sa.text("CREATE TABLE daily_task_items (id INTEGER PRIMARY KEY,item_type TEXT,CONSTRAINT ck_daily_task_items_type CHECK (item_type IN ('grammar','kanji','vocab','flashcard')))"))
        conn.execute(sa.text("INSERT INTO daily_task_items VALUES(1,'kanji')"))
        path=Path(__file__).parents[1]/'alembic/versions/0031_grammar_generated_sets.py'
        spec=importlib.util.spec_from_file_location('practice_migration',path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        with Operations.context(MigrationContext.configure(conn)):
            module.upgrade();module.upgrade()
        assert conn.execute(sa.text('SELECT item_type FROM daily_task_items WHERE id=1')).scalar()=='kanji'
        conn.execute(sa.text("INSERT INTO daily_task_items VALUES(2,'listening')"))


def test_dedup_shortfall_is_explained(context):
    db,user,other,client,app=context;rows=add_questions(db,4)
    rows[1].prompt=rows[0].prompt+'！';db.commit()
    data=start(client)
    assert len(data['questions'])==3
    assert 'duplicate_content' in data['selection_report']['reasons']


def test_configurable_daily_balance_and_disabled_categories():
    from app.services.exercise_selection import Candidate,choose_candidates
    import random
    pool=[Candidate(name,str(i),'N5' if name=='kanji' else 'N4',name,'quiz',f'{name} item {i}',category=name) for name in ['grammar','vocab','kanji','listening'] for i in range(30)]
    chosen=choose_candidates(pool,[],'N5',10,distribution={'grammar':3,'vocab':3,'kanji':2,'listening':2},rng=random.Random(1))
    assert chosen.report()['composition']=={'kanji':2,'grammar':3,'vocab':3,'listening':2}
    disabled=choose_candidates(pool,[],'N5',10,distribution={'grammar':1,'kanji':0})
    assert all(item.category=='grammar' for item in disabled.items)


def test_daily_listening_requires_owned_ready_audio(context,tmp_path,monkeypatch):
    from app.models.database import ListeningLesson
    from app.core.config import settings
    from app.services.daily_listening import listening_candidates
    db,user,other,client,app=context
    monkeypatch.setattr(settings,'listening_media_dir',str(tmp_path))
    for i in range(5):
        import wave
        with wave.open(str(tmp_path/f'{i}.wav'),'wb') as audio:
            audio.setparams((1,2,8000,0,'NONE','not compressed'));audio.writeframes(b'\x00\x10\x00\xf0'*4000)
        db.add(ListeningLesson(title=f'Lesson {i}',jlpt_level='N5',topic='test',segments=[{'ja':f'文{i}','vi':f'cau{i}','start_ms':0,'end_ms':1000}],source='seed',is_published=True,audio_path=f'{i}.wav'))
    db.add(ListeningLesson(title='Private',jlpt_level='N5',topic='test',segments=[{'ja':'秘密'}],source='library',created_by=other.id,is_published=True,audio_path='0.wav'))
    db.add(ListeningLesson(title='Missing',jlpt_level='N5',topic='test',segments=[{'ja':'音声なし'}],source='seed',is_published=True,audio_path='missing.wav'))
    db.commit()
    rows=listening_candidates(db,user.id,'N5',set())
    assert len(rows)==5
    for row in rows:
        assert len(row['payload']['options'])==4
        assert row['answer_key']['correct_answer'] in row['payload']['options']
        assert '秘密' not in row['payload']['options']


def test_fifty_ai_requests_are_bounded_and_rejections_numbered(context,monkeypatch):
    db,user,other,client,app=context
    rule=GrammarRule(rule_name='test',japanese_pattern='test',meaning='test',jlpt_level='N5');db.add(rule);db.commit()
    calls=[]
    async def generate(*args): calls.append(args);return '{}'
    monkeypatch.setattr(provider,'generate_raw_questions',generate)
    result=client.post('/api/grammar-practice/generate',json={'jlpt_level':'N5','grammar_rule_id':rule.id,'question_type':'fill_blank','count':50}).json()
    assert len(calls)==10 and result['saved']==0 and result['rejected']==50
    assert sorted(row['index'] for row in result['rejections'])==list(range(1,51))


def test_kanji_game_shortfall_metadata(monkeypatch):
    from app.api.kanji import get_dictionary_kanji_quiz,kanji_dictionary_service
    monkeypatch.setattr(kanji_dictionary_service,'quiz',lambda **kwargs:[{'question':str(i)} for i in range(3)])
    result=asyncio.run(get_dictionary_kanji_quiz(mode='meaning_match',jlpt='N5',count=5))
    assert len(result['items'])==3
    assert result['selection_report']=={'requested':5,'available':3,'shortfall':2,'reasons':['bank_exhausted','filtered_pool']}


def test_missed_kanji_links_to_exact_character(context,monkeypatch):
    from app.services.answer_explanations import explain_daily
    from app.services.kanji_dictionary_service import kanji_dictionary_service
    from types import SimpleNamespace
    from urllib.parse import urlparse,parse_qs
    db=context[0]
    monkeypatch.setattr(kanji_dictionary_service,'get_entry',lambda key:{'kanji':key,'meaning_vi':'ngày','jlpt':'N5'})
    monkeypatch.setattr(kanji_dictionary_service,'list_entries',lambda **kwargs:([],0))
    result=explain_daily(db,SimpleNamespace(item_type='kanji',source_id='日',answer_key={},payload={'level':'N5'}),'x',False)
    assert parse_qs(urlparse(result['link']).query)=={'mode':['study'],'character':['日'],'search':['日'],'level':['N5']}


@pytest.mark.parametrize('language',['vi','en'])
def test_old_daily_clients_receive_reading_projection_with_same_grading(context,language):
    from app.models.database import DailyTask,DailyTaskItem
    from app.api.daily import _read_task
    from app.services.daily_task_service import grade_daily_answer
    from datetime import date
    db,user,other,client,app=context
    task=DailyTask(user_id=user.id,task_date=date.today(),total_items=1,status='in_progress');db.add(task);db.flush()
    item=DailyTaskItem(daily_task_id=task.id,position=1,item_type='listening',source_id='123',question_type='listening_sentence',payload={'options':['日本語','英語','中国語','韓国語'],'audio_lesson_id':123},answer_key={'correct_answer':'日本語','legacy_reading_text':'日本語を勉強します。'});db.add(item);db.commit()
    old=_read_task(db,task,language=language)['items'][0]
    new=_read_task(db,task,supports_listening=True,language=language)['items'][0]
    assert old['item_type']=='vocab' and old['compatibility_mode']=='reading'
    assert new['item_type']=='listening' and old['id']==new['id']==item.id
    assert '日本語を勉強します。' in old['payload']['prompt']
    assert ('Read the passage' if language=='en' else 'Đọc đoạn sau') in old['payload']['prompt']
    assert 'correct_answer' not in old and 'correct_answer' not in new
    assert grade_daily_answer(item.item_type,item.question_type,'日本語',item.answer_key)
