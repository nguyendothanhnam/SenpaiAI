from datetime import date
from io import BytesIO
import wave

import pytest
from fastapi import FastAPI, Header
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import daily, listening
from app.core.auth import get_current_active_user
from app.core.database import Base, get_db
from app.models.database import User, ListeningLesson, DailyTask, DailyTaskItem
from app.services.daily_listening import listening_candidates


@pytest.fixture
def context(tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings,'listening_media_dir',str(tmp_path))
    engine=create_engine('sqlite://',connect_args={'check_same_thread':False},poolclass=StaticPool)
    Base.metadata.create_all(engine,tables=[User.__table__,ListeningLesson.__table__,DailyTask.__table__,DailyTaskItem.__table__])
    db=sessionmaker(bind=engine)()
    users=[User(email=f'media{i}@example.test',username=f'media{i}',hashed_password='test')for i in [1,2]]
    db.add_all(users);db.flush()
    with wave.open(str(tmp_path/'question.wav'),'wb')as audio:
        audio.setparams((1,2,8000,0,'NONE','not compressed'))
        audio.writeframes(b'\x00\x10\x00\xf0'*4000+b'\x00\x20\x00\xe0'*4000)
    lessons=[]
    for owner,source,topic,level in [(None,'seed','Travel','N3'),(users[0].id,'library','Work','N3'),(users[1].id,'library','Private topic','N3'),(None,'seed','School','N5')]:
        row=ListeningLesson(title=topic,jlpt_level=level,topic=topic,source=source,created_by=owner,is_published=True,audio_path='question.wav',segments=[{'ja':topic,'start_ms':1000,'end_ms':2000}])
        db.add(row);lessons.append(row)
    db.flush()
    task=DailyTask(user_id=users[0].id,task_date=date(2026,12,5),status='in_progress',total_items=1)
    db.add(task);db.flush()
    item=DailyTaskItem(daily_task_id=task.id,position=1,item_type='listening',source_id=str(lessons[0].id),question_type='listening_sentence',payload={'audio_lesson_id':lessons[0].id},answer_key={'correct_answer':'Travel'})
    db.add(item);db.commit()
    app=FastAPI();app.include_router(daily.router,prefix='/api');app.include_router(listening.router,prefix='/api')
    app.dependency_overrides[get_db]=lambda:db
    def auth(x_user:int=Header(1)):
        return users[x_user-1]
    app.dependency_overrides[get_current_active_user]=auth
    app.dependency_overrides[listening.optional_current_user]=auth
    yield db,users,lessons,item,TestClient(app),tmp_path
    db.close();engine.dispose()


def test_source_topic_counts_use_visible_full_result_before_pagination(context):
    db,users,lessons,item,client,_=context
    data=client.get('/api/listening/lessons',params={'jlpt_level':'N3','limit':1}).json()
    assert data['total']==2 and len(data['items'])==1
    assert data['facets']['sources']==[{'value':'library','count':1},{'value':'seed','count':1}]
    assert data['facets']['topics']==[{'value':'Travel','count':1},{'value':'Work','count':1}]
    assert 'Private topic' not in str(data)
    selected=client.get('/api/listening/lessons',params={'jlpt_level':'N3','source':'seed','topic':'Travel'}).json()
    assert selected['total']==1 and selected['facets']==data['facets']
    assert client.get('/api/listening/lessons',params={'jlpt_level':'N3','search':'Work'}).json()['facets']['topics']==[{'value':'Work','count':1}]


def test_daily_audio_matches_only_the_saved_answer_segment_and_is_owner_scoped(context):
    db,users,lessons,item,client,_=context
    response=client.get(f'/api/daily/items/{item.id}/audio')
    assert response.status_code==200 and response.headers['content-type']=='audio/wav'
    assert response.headers['cache-control']=='private, no-store'
    with wave.open(BytesIO(response.content))as audio:
        assert audio.getnframes()==8000
        assert audio.readframes(8000)==b'\x00\x20\x00\xe0'*4000
    assert client.get(f'/api/daily/items/{item.id}/audio',headers={'x-user':'2'}).status_code==404
    assert item.user_answer is None


@pytest.mark.parametrize('failure',['missing','escape','corrupt','silent','constant','bad_timing','wrong_answer','foreign_lesson'])
def test_unusable_or_inaccessible_audio_is_reported_without_tts_or_grading(context,failure):
    db,users,lessons,item,client,root=context
    lesson=lessons[0]
    if failure=='missing':lesson.audio_path='missing.wav'
    elif failure=='escape':lesson.audio_path='../outside.wav'
    elif failure=='corrupt':(root/'question.wav').write_bytes(b'not a wave')
    elif failure in ('silent','constant'):
        with wave.open(str(root/'question.wav'),'wb')as audio:
            audio.setparams((1,2,8000,0,'NONE','not compressed'));audio.writeframes((b'\x00\x00' if failure=='silent' else b'\x00\x10')*16000)
    elif failure=='bad_timing':lesson.segments=[{'ja':'Travel','start_ms':9000,'end_ms':12000}]
    elif failure=='wrong_answer':item.answer_key={'correct_answer':'not in lesson'}
    elif failure=='foreign_lesson':item.payload={'audio_lesson_id':lessons[2].id}
    db.commit()
    result=client.get(f'/api/daily/items/{item.id}/audio')
    assert result.status_code==(404 if failure=='foreign_lesson' else 503)
    assert item.user_answer is None


def test_new_daily_candidates_exclude_corrupt_or_silent_files(context):
    db,users,lessons,item,client,root=context
    (root/'question.wav').write_bytes(b'not a wave')
    assert listening_candidates(db,users[0].id,'N3',set())==[]
