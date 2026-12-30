import asyncio
import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api import library, auth, grammar_practice, listening, chat
from app.core.database import Base, get_db
from app.core.auth import get_current_active_user, get_current_user, create_access_token
from app.models.database import Document, User, AuthSession
from app.models.schemas import DocumentCreate, DocumentUpdate, ChatMessage
from app.services.library_service import library_service
from app.services.vector_db import chroma_service
from app.services.auth_sessions import start_session, rotate_session, revoke_session
from app.services.chat_knowledge import library_knowledge


@pytest.fixture
def env(tmp_path, monkeypatch):
    engine = sa.create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
    @sa.event.listens_for(engine, 'connect')
    def configure(connection, _):
        connection.create_function('char_length', 1, len)
        connection.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine)
    db = Session(engine)
    users = [User(email=f'user{i}@example.com', username=f'user{i}', hashed_password='test') for i in range(2)]
    db.add_all(users); db.commit()
    monkeypatch.setattr(chroma_service, 'records', {})
    monkeypatch.setattr(chroma_service, 'vector_file', str(tmp_path/'vectors.json'))
    monkeypatch.setattr(chroma_service, 'get_embedding', lambda _: np.ones(768, dtype=np.float32))
    shared = library_service.create_document(db, DocumentCreate(title='Shared', content='Shared lesson', document_type='grammar'))
    private = [library_service.create_document(db, DocumentCreate(title=f'Secret{i}', content=f'Private keigo secret{i}', document_type='culture', jlpt_level='N1'), user_id=u.id) for i, u in enumerate(users)]
    app = FastAPI()
    for router in (library.router, auth.router, grammar_practice.router, listening.router):
        app.include_router(router, prefix='/api')
    active = [users[0]]
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_active_user] = lambda: active[0]
    with TestClient(app) as client:
        yield db, users, shared, private, client, active
    db.close(); engine.dispose()


def test_two_accounts_all_library_surfaces_and_permissions(env):
    db, users, shared, private, client, active = env
    for index, user in enumerate(users):
        active[0] = user
        mine, other = private[index], private[1-index]
        items = client.get('/api/library/documents').json()['items']
        assert {d['id'] for d in items} == {shared.id, mine.id}
        own = next(d for d in items if d['id'] == mine.id)
        assert own['is_mine'] and own['can_edit'] and own['can_delete'] and own['scope'] == 'personal'
        assert not next(d for d in items if d['id'] == shared.id)['can_edit']
        assert client.get('/api/library/documents', params={'scope':'mine'}).json()['total'] == 1
        assert client.get('/api/library/documents', params={'scope':'system'}).json()['total'] == 1
        for method, payload in [('get', None), ('put', {'title':'stolen'}), ('delete', None)]:
            assert client.request(method, f'/api/library/documents/{other.id}', json=payload).status_code == 404
        assert client.put(f'/api/library/documents/{shared.id}', json={'title':'overwrite'}).status_code == 403
        assert client.delete(f'/api/library/documents/{shared.id}').status_code == 403
        results = client.post('/api/library/search', json={'query':'secret'}).json()['results']
        assert other.id not in {d['id'] for d in results}
        assert client.get('/api/library/stats').json()['total_documents'] == 2
        assert client.get('/api/library/stats').json()['vector_chunks'] == 2
        assert client.get('/api/library/stats', params={'scope':'system'}).json()['total_documents'] == 1
        # Cross-account documents are rejected before any AI request.
        assert client.post('/api/grammar-practice/from-library', json={'document_id':other.id,'jlpt_level':'N5','question_type':'fill_blank','count':1}).status_code == 404
        assert client.post('/api/listening/lessons/from-library', json={'document_id':other.id}).status_code == 404
        assert client.post('/api/listening/lessons/from-library/save', json={'document_id':other.id,'title':'x','description':'x','jlpt_level':'N5','topic':'x','segments':[{'ja':'日本語','vi':'Tiếng Nhật'}]*4}).status_code == 404
        assert client.put(f'/api/library/documents/{mine.id}', json={'title':f'Updated{index}'}).status_code == 200
    # Default service calls have access to system documents only.
    assert library_service.list_documents(db)[1] == 1
    assert library_service.stats(db).total_documents == 1


def test_keyword_categories_upload_and_untrusted_vector_results(env, monkeypatch):
    db, users, shared, private, client, active = env
    private[1].document_type = 'other-only'; private[1].jlpt_level = 'N2'; db.commit()
    categories = client.get('/api/library/categories').json()
    assert 'other-only' not in categories['document_types'] and 'N2' not in categories['jlpt_levels']
    # Even a stale or malicious vector result cannot bypass SQL permissions.
    monkeypatch.setattr(chroma_service, 'search_documents', lambda **_: [{'metadata':{'document_id':str(private[1].id)},'similarity_score':1}])
    assert client.post('/api/library/search', json={'query':'secret1'}).json()['results'] == []
    monkeypatch.setattr(chroma_service, 'search_documents', lambda **_: [])
    assert client.post('/api/library/search', json={'query':'secret1'}).json()['results'] == []
    assert [d['id'] for d in client.post('/api/library/search', json={'query':'secret0'}).json()['results']] == [private[0].id]
    uploaded = client.post('/api/library/upload', files={'file':('notes.txt', b'Personal uploaded notes', 'text/plain')}).json()
    assert uploaded['scope'] == 'personal' and uploaded['can_edit']
    active[0] = users[1]
    assert client.get(f"/api/library/documents/{uploaded['id']}").status_code == 404


def test_vector_metadata_default_safe_and_account_deletion(env):
    db, users, shared, private, client, active = env
    ids = lambda **kwargs: {int(r['metadata']['document_id']) for r in chroma_service.search_documents('keigo', **kwargs)}
    assert ids() == {shared.id}
    assert ids(user_id=users[0].id) == {shared.id, private[0].id}
    chroma_service.records['legacy'] = {'metadata': {'document_id':'999'}, 'vector':np.ones(768).tolist()}
    assert 999 not in ids(user_id=users[0].id)
    own_id, other_id = private[0].id, private[1].id
    assert client.delete('/api/auth/me').status_code == 204
    assert db.get(Document, own_id) is None
    assert db.get(Document, other_id) is not None and db.get(Document, shared.id) is not None
    assert all(r.get('metadata', {}).get('document_id') != str(own_id) for r in chroma_service.records.values())


def test_private_documents_never_enter_chat_evidence(env, monkeypatch):
    db, users, shared, private, _, _ = env
    for doc in private:
        doc.content = 'Keigo Japanese honorific language: secret private account notes about business keigo.'
    db.commit()
    assert library_knowledge(db, 'Explain Japanese keigo honorific language', 'en') == ('', [], None)
    # Force the semantic branch, capturing candidates passed to retrieval.
    captured = []
    def retrieve(*args, **kwargs):
        captured.append(kwargs['document_ids'])
        return []
    monkeypatch.setattr(chat, 'local_knowledge', lambda *args: ('', [], None))
    monkeypatch.setattr(chat, 'library_knowledge', lambda *args: ('', [], None))
    monkeypatch.setattr(chroma_service, 'search_documents', retrieve)
    response = asyncio.run(chat.send_message(ChatMessage(message='Explain Japanese keigo honorific language', response_language='en'), users[0], db))
    assert captured and all(str(doc.id) not in ids for ids in captured for doc in private)
    assert not response.sources


def test_refresh_rotation_replay_expiry_revocation_and_legacy_access(env):
    db, users, *_ = env
    first = start_session(db, users[0])
    row = db.query(AuthSession).one()
    assert first['refresh_token'] not in row.refresh_hash
    second = rotate_session(db, first['refresh_token'])
    assert second['refresh_token'] != first['refresh_token']
    with pytest.raises(Exception) as error: rotate_session(db, first['refresh_token'])
    assert error.value.status_code == 401
    from fastapi.security import HTTPAuthorizationCredentials
    assert get_current_user(HTTPAuthorizationCredentials(scheme='Bearer',credentials=second['access_token']),db).id == users[0].id
    revoke_session(db, second['refresh_token'])
    with pytest.raises(Exception): rotate_session(db, second['refresh_token'])
    with pytest.raises(Exception): get_current_user(HTTPAuthorizationCredentials(scheme='Bearer',credentials=second['access_token']),db)
    legacy = create_access_token({'sub':users[0].email})
    assert get_current_user(HTTPAuthorizationCredentials(scheme='Bearer',credentials=legacy),db).id == users[0].id
    third = start_session(db, users[0])
    db.query(AuthSession).filter_by(id=third['refresh_token'].split('.')[0]).update({'expires_at':datetime.now(timezone.utc)-timedelta(seconds=1)})
    db.commit()
    with pytest.raises(Exception): rotate_session(db, third['refresh_token'])


def test_migration_repeat_safe_preserves_legacy_scope_and_deletion():
    path = Path(__file__).parents[1]/'alembic/versions/0030_document_scope_sessions.py'
    spec = importlib.util.spec_from_file_location('scope_migration', path)
    migration = importlib.util.module_from_spec(spec); spec.loader.exec_module(migration)
    engine = sa.create_engine('sqlite://')
    with engine.begin() as connection:
        connection.exec_driver_sql('PRAGMA foreign_keys=ON')
        connection.exec_driver_sql('CREATE TABLE users (id INTEGER PRIMARY KEY)')
        connection.exec_driver_sql('CREATE TABLE documents (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL)')
        connection.exec_driver_sql('INSERT INTO users VALUES (1)')
        connection.exec_driver_sql('INSERT INTO documents VALUES (1, NULL), (2, 1)')
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade(); migration.upgrade()
        assert connection.exec_driver_sql('SELECT scope FROM documents ORDER BY id').scalars().all() == ['system', 'personal']
        connection.exec_driver_sql('DELETE FROM users WHERE id=1')
        assert connection.exec_driver_sql('SELECT id FROM documents').scalars().all() == [1]
    engine.dispose()


def test_reindex_idempotent_preserves_embeddings_and_drops_orphans(env):
    db, *_ = env
    spec = importlib.util.spec_from_file_location('reindex_scope', Path(__file__).parents[1]/'scripts/reindex_document_scope.py')
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    records = dict(chroma_service.records)
    for value in records.values(): value['metadata'].pop('scope', None)
    records['orphan'] = {'metadata':{'document_id':'99999'}}
    docs = {str(d.id):d for d in db.query(Document)}
    result = module.reconcile(records, docs)
    assert 'orphan' not in result
    assert result == module.reconcile(result, docs)
    for key in result: assert result[key]['vector'] == records[key]['vector']


def test_registration_rejects_empty_credentials_even_without_browser_validation(env):
    *_, client, active = env
    for username, password in [('', 'abcdef'), ('   ', 'abcdef'), ('valid', ''), ('valid', '123')]:
        response = client.post('/api/auth/register', json={'email':'new@example.com','username':username,'password':password})
        assert response.status_code == 422


def test_login_refresh_logout_http_contract_remains_additive(env, monkeypatch):
    db, users, shared, private, client, active = env
    monkeypatch.setattr(auth, 'verify_password', lambda plain, hashed: plain == 'correct-password')
    rejected = client.post('/api/auth/login', json={'email':users[0].email,'password':'wrong'})
    assert rejected.status_code == 401
    first = client.post('/api/auth/login', json={'email':users[0].email,'password':'correct-password'})
    assert first.status_code == 200
    token = first.json()
    assert token['access_token'] and token['token_type'] == 'bearer'
    assert token['expires_in'] > 0 and token['refresh_token']
    rotated = client.post('/api/auth/refresh', json={'refresh_token':token['refresh_token']})
    assert rotated.status_code == 200
    assert rotated.json()['access_token'] != token['access_token']
    assert client.post('/api/auth/refresh', json={'refresh_token':token['refresh_token']}).status_code == 401
    assert client.post('/api/auth/logout', json={'refresh_token':rotated.json()['refresh_token']}).status_code == 204
    assert client.post('/api/auth/refresh', json={'refresh_token':rotated.json()['refresh_token']}).status_code == 401


def test_seed_never_overwrites_personal_document_with_matching_title(env):
    db, users, shared, private, *_ = env
    from app.services import data_setup
    original = private[0].content
    # Builtin title collision must result in a separate shared document.
    source = data_setup.source_documents()[0]
    private[0].title = source['title']; db.commit()
    data_setup.seed_documents(db)
    assert db.get(Document, private[0].id).content == original
    assert db.query(Document).filter_by(title=source['title'],scope='system').count() == 1
