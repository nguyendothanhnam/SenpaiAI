import asyncio,importlib.util,json,time
from pathlib import Path
from types import SimpleNamespace
import pytest
import sqlalchemy as sa
import httpx
from sqlalchemy.orm import Session
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from app.services import grammar_pipeline as pipeline
from app.services.llm_service import JapaneseLearningService
from app.core.config import settings

CASES=json.loads((Path(__file__).parent/'data/grammar_analysis_30.json').read_text(encoding='utf-8'))

@pytest.fixture(autouse=True)
def caches():
    pipeline.CACHE.clear();pipeline.BASE_CACHE.clear()
    yield
    pipeline.CACHE.clear();pipeline.BASE_CACHE.clear()

@pytest.mark.parametrize('case',CASES,ids=lambda c:c['text'])
def test_all_30_retain_every_nonpunctuation_span_and_fallback(case,monkeypatch):
    service=JapaneseLearningService()
    async def offline(*a,**kw):raise ConnectionError('offline')
    monkeypatch.setattr(service.service,'analyze_grammar',offline)
    result=asyncio.run(service.analyze_grammar(case['text'],response_language='vi'))
    assert result['analysis_status']in ('partial','complete')
    covered=set()
    for word in result['vocabulary']:
        assert word['term']==case['text'][word['start']:word['end']]
        covered.update(range(word['start'],word['end']))
        if not word['dictionary_found']:assert not word['meaning']
    assert all(i in covered or char.isspace() or char in '。、！？!?「」『』（）(),.：:;；'for i,char in enumerate(case['text']))
    assert result['difficulty_details']['formula'];assert 'ai'in result['timings_ms']
    for expected in case['patterns']:
        assert any(expected.replace(' ','') in point['pattern'].replace(' ','')for point in result['grammar_patterns']),(expected,result['grammar_patterns'])

def test_unknown_kana_and_latin_still_succeed_without_any_grammar(monkeypatch):
    service=JapaneseLearningService()
    async def offline(*a,**kw):raise RuntimeError('offline')
    monkeypatch.setattr(service.service,'analyze_grammar',offline)
    for text in ('こんにちは。','猫。','あいうえお XYZ123。'):
        result=asyncio.run(service.analyze_grammar(text,response_language='en'))
        assert result['vocabulary'];assert result['sentence_meaning']is None

def test_rules_return_before_model_and_full_timeout_is_bounded(monkeypatch):
    service=JapaneseLearningService();calls=[]
    async def slow(*a,**kw):calls.append(1);await asyncio.sleep(60)
    monkeypatch.setattr(service.service,'analyze_grammar',slow);monkeypatch.setattr(settings,'grammar_analysis_ai_seconds',.05)
    base=asyncio.run(service.analyze_grammar('猫とPC。',response_language='vi',stage='rules'));assert calls==[];assert base['ai_status']=='pending'
    tick=time.monotonic();full=asyncio.run(service.analyze_grammar('猫とPC。',response_language='vi'))
    assert time.monotonic()-tick<.5;assert full['ai_status']=='timeout';assert full['vocabulary']==base['vocabulary']

def test_malformed_model_and_cache_copy_are_safe(monkeypatch):
    service=JapaneseLearningService();calls=[]
    async def invalid(*a,**kw):calls.append(1);return {'sentence_meaning':[]}
    monkeypatch.setattr(service.service,'analyze_grammar',invalid)
    first=asyncio.run(service.analyze_grammar('猫。',response_language='vi'));first['vocabulary'].clear()
    second=asyncio.run(service.analyze_grammar('猫。',response_language='vi'));assert second['vocabulary'];assert len(calls)==1
    asyncio.run(service.analyze_grammar('猫。',response_language='en'));assert len(calls)==2

@pytest.mark.parametrize('failure',['offline','read_timeout','bad_json','http_error'])
def test_real_provider_transport_failures_keep_analysis(failure,monkeypatch):
    from app.services import ollama_service as module
    service=JapaneseLearningService();service.service=module.OllamaJapaneseLearningService()
    original=httpx.AsyncClient
    def respond(request):
        if failure=='offline':raise httpx.ConnectError('offline',request=request)
        if failure=='read_timeout':raise httpx.ReadTimeout('slow',request=request)
        if failure=='http_error':return httpx.Response(404,json={'error':'model not found'})
        return httpx.Response(200,json={'done':True,'message':{'content':'not JSON'}})
    monkeypatch.setattr(module.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(respond),**kwargs))
    result=asyncio.run(service.analyze_grammar('猫とPC。',response_language='vi'))
    assert result['ai_status']=='unavailable';assert result['vocabulary'];assert result['analysis_status']=='partial'

def test_tokenizer_deadline_retains_input_in_explicit_limited_fallback(monkeypatch):
    service=JapaneseLearningService();monkeypatch.setattr(settings,'grammar_analysis_rules_seconds',.05)
    def slow(*a):time.sleep(.2);return []
    monkeypatch.setattr(pipeline,'tokens',slow)
    result=asyncio.run(service.analyze_grammar('猫とPC。',response_language='vi',stage='rules'))
    assert result['analysis_source']=='rules_limited';assert result['ai_status']=='rules_timeout'
    assert result['vocabulary'][0]['term']=='猫とPC。';assert result['sentence_meaning']is None

def test_difficulty_is_dictionary_evidence_not_model_label(monkeypatch):
    result=pipeline.base_analysis('国によって文化が違います。','vi')
    assert any(f['rank']>=3 for f in result['difficulty_details']['factors']if f['factor']=='grammar')
    assert result['jlpt_level']in ('N3','N2','N1')
    for token in result['vocabulary']:
        if not token['dictionary_found'] and token['source']!='rule':assert token['jlpt_level']is None

def test_ai_cannot_replace_dictionary_or_difficulty_and_gloss_is_checked(monkeypatch):
    service=JapaneseLearningService()
    async def model(*a,**kw):return {'sentence_meaning':'Nước.','jlpt_level':'N1','difficulty_score':10,'vocabulary':[{'term':'火','meaning':'lửa'}]}
    monkeypatch.setattr(service.service,'analyze_grammar',model)
    result=asyncio.run(service.analyze_grammar('水。',response_language='vi'))
    assert result['sentence_meaning']=='Nước.';assert result['ai_status']=='complete'
    assert result['jlpt_level']=='N5';assert result['vocabulary'][0]['term']=='水'
    pipeline.CACHE.clear()
    async def bad(*a,**kw):return {'sentence_meaning':'Lửa.'}
    monkeypatch.setattr(service.service,'analyze_grammar',bad)
    result=asyncio.run(service.analyze_grammar('水。',response_language='vi'))
    assert result['sentence_meaning']is None;assert 'dictionary_mismatch'in result['translation_check']['issues']

def test_ai_grammar_hints_require_literal_evidence_and_do_not_assign_level(monkeypatch):
    service=JapaneseLearningService();text='本は水です。'
    async def model(*a,**kw):return {'sentence_meaning':'','jlpt_level':'N1','grammar_patterns':[
        {'pattern':'〜は〜です','evidence':text,'explanation':'Nêu chủ đề và nhận định về chủ đề.'},
        {'pattern':'〜ばかり','evidence':'ばかり','explanation':'Chỉ toàn làm một việc.'}]}
    monkeypatch.setattr(service.service,'analyze_grammar',model)
    result=asyncio.run(service.analyze_grammar(text,response_language='vi'))
    hints=[p for p in result['grammar_patterns']if p.get('source')=='ai_unreviewed']
    assert len(hints)==1;assert hints[0]['pattern']=='〜は〜です';assert hints[0]['example']==text
    assert hints[0]['jlpt_level']is None;assert result['jlpt_level']=='N5'

def test_existing_openai_provider_uses_same_grounded_contract():
    class Model:
        async def agenerate(self,messages):
            assert '水' in messages[0][1].content
            return SimpleNamespace(generations=[[SimpleNamespace(text='{"sentence_meaning":"Nước."}')]])
    result=asyncio.run(pipeline.analyze(SimpleNamespace(provider='openai',grammar_llm=Model()),'水。','vi'))
    assert result['ai_status']=='complete';assert result['jlpt_level']=='N5';assert result['vocabulary'][0]['term']=='水'

def test_long_text_is_analyzed_without_truncated_model_translation(monkeypatch):
    service=JapaneseLearningService()
    async def unexpected(*a,**kw):pytest.fail('No AI for text beyond context budget')
    monkeypatch.setattr(service.service,'analyze_grammar',unexpected)
    result=asyncio.run(service.analyze_grammar('猫とPC。'*201,response_language='vi'))
    assert result['ai_status']=='long_input';assert result['vocabulary']

@pytest.mark.parametrize('source,translation,issue',[
 ('水を飲みません。','Tôi uống nước.','negation'),('本を読みたい。','Đọc sách.','desire'),
 ('猫。','Có 9 con mèo.','added_number'),('猫。','Tôi thấy mèo.','added_subject')])
def test_translation_contradictions(source,translation,issue):assert issue in pipeline.translation_issues(source,translation,'vi')

def test_negative_morphology_is_not_always_semantic_negation():
    assert 'negation'not in pipeline.translation_issues('彼は来るに違いない。','Anh ấy chắc chắn sẽ đến.','vi')
    assert pipeline.translation_issues('宿題をしなければなりません。','Phải làm bài tập.','vi')==[]
    assert 'obligation'in pipeline.translation_issues('宿題をしなければなりません。','Không cần làm bài tập.','vi')
    assert pipeline.translation_issues('冷たい水です。','Nước lạnh.','vi')==[]
    assert 'desire'in pipeline.translation_issues('水を飲みたくない。','Không uống nước.','vi')
    assert not any(p['pattern']=='うちに'for p in pipeline.patterns('うちに帰ります。','vi'))
    assert pipeline.novel_translation_content('水。','Nước Hà Nội.',[{'meaning':'nước'}],'vi')
    assert not pipeline.novel_translation_content('水。','Nước.',[{'meaning':'nước'}],'vi')

def test_report_migration_twice_and_private_owner_cascade():
    engine=sa.create_engine('sqlite://')
    with engine.begin() as db:
        db.exec_driver_sql('PRAGMA foreign_keys=ON');db.exec_driver_sql('CREATE TABLE users (id INTEGER PRIMARY KEY)');db.exec_driver_sql('INSERT INTO users VALUES(1)')
        path=Path(__file__).parents[1]/'alembic/versions/0032_grammar_translation_reports.py'
        spec=importlib.util.spec_from_file_location('report_migration',path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        with Operations.context(MigrationContext.configure(db)):module.upgrade();module.upgrade()
        db.exec_driver_sql("INSERT INTO grammar_translation_reports(user_id,text,translation) VALUES(1,'私','sai')")
        db.exec_driver_sql('DELETE FROM users WHERE id=1')
        assert db.exec_driver_sql('SELECT count(*) FROM grammar_translation_reports').scalar()==0
    engine.dispose()

def test_report_api_owns_feedback_and_limits_input():
    from app.api.analysis import router
    from app.core.database import get_db
    from app.core.auth import get_current_active_user
    from app.models.database import User,GrammarTranslationReport
    engine=sa.create_engine('sqlite://',connect_args={'check_same_thread':False},poolclass=StaticPool)
    User.__table__.create(engine);GrammarTranslationReport.__table__.create(engine)
    with Session(engine) as db:
        users=[User(username=str(i),email=f'{i}@example.test',hashed_password='x')for i in range(2)];db.add_all(users);db.commit()
        active=[users[0]];app=FastAPI();app.include_router(router);app.dependency_overrides[get_db]=lambda:db;app.dependency_overrides[get_current_active_user]=lambda:active[0]
        client=TestClient(app)
        for user in users:
            active[0]=user;response=client.post('/analysis/grammar/report',json={'text':'猫','translation':'sai','user_id':999});assert response.status_code==201
            assert db.get(GrammarTranslationReport,response.json()['id']).user_id==user.id
        assert client.post('/analysis/grammar/report',json={'text':'x','translation':'x','comment':'x'*1001}).status_code==422
    engine.dispose()

def test_api_keeps_original_text_and_offsets_with_leading_whitespace(monkeypatch):
    from app.api import analysis as api
    from app.models.schemas import GrammarAnalysisRequest
    async def analyze(text,**kwargs):return pipeline.base_analysis(text,'vi')
    monkeypatch.setattr(api.japanese_service,'analyze_grammar',analyze)
    source='  水。  '
    result=asyncio.run(api.analyze_grammar(GrammarAnalysisRequest(text=source),SimpleNamespace(ui_language='vi')))
    assert result.text==source
    assert all(source[word['start']:word['end']]==word['term']for word in result.vocabulary)
