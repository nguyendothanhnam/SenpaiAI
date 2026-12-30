"""One deny-by-default policy shared by SQL, API and retrieval."""
from sqlalchemy import and_, or_
from ..models.database import Document


def visible_documents(user_id=None, scope="all"):
    system = Document.scope == "system"
    mine = and_(Document.scope == "personal", Document.user_id == user_id) if user_id is not None else Document.id < 0
    return system if scope == "system" else mine if scope == "mine" else or_(system, mine)


def permissions(document, user_id):
    mine = document.scope == "personal" and user_id is not None and document.user_id == user_id
    return {"scope": document.scope, "is_mine": mine, "can_edit": mine, "can_delete": mine}


def present(document, user_id):
    from ..models.schemas import Document as Schema
    return Schema.model_validate(document).model_copy(update=permissions(document, user_id))
