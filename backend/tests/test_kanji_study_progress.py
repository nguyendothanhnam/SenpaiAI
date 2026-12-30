import importlib.util
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlparse,parse_qs
import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.api.kanji_study import router
from app.core.auth import get_current_active_user
from app.core.database import Base,get_db
from app.models.database import User,UserKanjiStudyProgress
from app.services.answer_explanations import explain_daily


@pytest.fixture
def context():
    engine=sa.create_engine('sqlite://',connect_args={'check_same_thread':False},poolclass=StaticPool)
    @sa.event.listens_for(engine,'connect')
    def fk(connection,_):connection.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine,tables=[User.__table__,UserKanjiStudyProgress.__table__])
    db=sessionmaker(bind=engine,expire_on_commit=False)()
    users=[User(email=f'study{i}@test.local',username=f'study{i}',hashed_password='x') for i in range(2)]
    db.add_all(users);db.commit()
    current=[0];app=FastAPI();app.include_router(router)
    app.dependency_overrides[get_current_active_user]=lambda:users[current[0]]
    app.dependency_overrides[get_db]=lambda:db
    with TestClient(app) as client:yield client,db,users,current
    db.close();engine.dispose()


def test_reviews_survive_new_session_deduplicate_and_isolate_two_accounts(context):
    client,db,users,current=context
    assert client.get('/kanji-study/progress').json()=={'items':[],'total':0}
    first=client.put('/kanji-study/progress/倒',json={'method':'review'})
    assert first.status_code==200 and first.json()['character']=='倒' and first.json()['level']=='N3'
    again=client.put('/kanji-study/progress/倒',json={'method':'quiz'})
    assert again.json()==first.json()
    assert client.get('/kanji-study/progress').json()['total']==1
    db.expire_all()
    assert db.get(UserKanjiStudyProgress,(users[0].id,'倒')) is not None
    with sessionmaker(bind=db.bind)() as restored:
        assert restored.get(UserKanjiStudyProgress,(users[0].id,'倒')).character=='倒'
    current[0]=1
    assert client.get('/kanji-study/progress').json()['items']==[]
    assert client.put('/kanji-study/progress/日',json={'method':'quiz'}).status_code==200
    current[0]=0
    assert [row['character'] for row in client.get('/kanji-study/progress').json()['items']]==['倒']
    db.execute(sa.delete(User).where(User.id==users[0].id));db.commit()
    assert db.query(UserKanjiStudyProgress).count()==1


@pytest.mark.parametrize('character',['abc','A','あ','龍龍'])
def test_invalid_or_unknown_character_does_not_create_progress(context,character):
    client,db,_,_=context
    assert client.put('/kanji-study/progress/'+character,json={'method':'review'}).status_code==404
    assert db.query(UserKanjiStudyProgress).count()==0


def test_reading_and_invalid_method_never_mark_a_review(context):
    client,db,_,_=context
    for _ in range(3):assert client.get('/kanji-study/progress').status_code==200
    assert client.put('/kanji-study/progress/倒',json={'method':'reveal'}).status_code==422
    assert db.query(UserKanjiStudyProgress).count()==0


@pytest.mark.parametrize('character,level',[('倒','N3'),('葉','N3'),('日','N5'),('旅','N4')])
def test_daily_lesson_link_identifies_exact_kanji_and_dictionary_level(character,level):
    item=SimpleNamespace(item_type='kanji',source_id=character,answer_key={},payload={'level':level})
    result=explain_daily(None,item,'wrong',True)
    params=parse_qs(urlparse(result['link']).query)
    assert params=={'mode':['study'],'character':[character],'search':[character],'level':[level]}
    assert result['kanji']['character']==character


def test_migration_can_run_twice_when_table_already_exists():
    file=Path(__file__).resolve().parents[1]/'alembic/versions/0034_kanji_study_progress.py'
    spec=importlib.util.spec_from_file_location('study_migration',file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    assert module.revision=='0034' and module.down_revision=='0033'
    engine=sa.create_engine('sqlite://')
    with engine.begin() as connection:
        connection.execute(sa.text('CREATE TABLE users (id INTEGER PRIMARY KEY)'))
        with Operations.context(MigrationContext.configure(connection)):
            module.upgrade();module.upgrade()
        assert 'user_kanji_study_progress' in sa.inspect(connection).get_table_names()
