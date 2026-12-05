"""A broken schema must report unavailability, never a successful empty library."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
import sqlalchemy as sa
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from types import SimpleNamespace
from app.api.library import router
from app.core.database import get_db
from app.core.auth import get_current_active_user
from app.services.library_service import library_service


@pytest.mark.parametrize('endpoint',['/library/documents','/library/stats'])
def test_missing_scope_is_503_not_empty_success(endpoint):
    engine=sa.create_engine('sqlite://',connect_args={'check_same_thread':False},poolclass=StaticPool)
    with engine.begin() as connection:
        connection.execute(sa.text('CREATE TABLE documents (id INTEGER PRIMARY KEY, title TEXT, document_type TEXT, jlpt_level TEXT, user_id INTEGER)'))
        connection.execute(sa.text("INSERT INTO documents VALUES (1,'Existing shared lesson','grammar','N5',NULL)"))
    with Session(engine) as db:
        app=FastAPI();app.include_router(router)
        app.dependency_overrides[get_db]=lambda:db
        app.dependency_overrides[get_current_active_user]=lambda:SimpleNamespace(id=1,is_active=True)
        with TestClient(app) as client:
            response=client.get(endpoint)
        assert response.status_code==503
        assert response.json()=={'detail':'library_unavailable'}
        # Failed transaction is rolled back and the original data remains readable.
        assert db.execute(sa.text('SELECT count(*) FROM documents')).scalar_one()==1
    engine.dispose()


def test_healthy_empty_database_still_returns_real_zero(monkeypatch):
    from app.models.database import Document,User
    engine=sa.create_engine('sqlite://')
    User.__table__.create(engine);Document.__table__.create(engine)
    monkeypatch.setattr('app.services.library_service.chroma_service.get_collection_stats',lambda **kwargs:{})
    with Session(engine) as db:
        assert library_service.list_documents(db)==([],0)
        assert library_service.stats(db).total_documents==0
    engine.dispose()
