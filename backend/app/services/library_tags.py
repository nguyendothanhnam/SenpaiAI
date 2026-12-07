"""Personal tags live in the existing document JSON; no global taxonomy is mutated."""
from fastapi import HTTPException
from ..models.database import Document, User

MAX_TAGS = 10
MAX_TAG_LENGTH = 40
MAX_PERSONAL_TAGS = 100


def normalized(tags):
    result, seen = [], set()
    for raw in tags or []:
        tag = raw.strip()
        if not tag:
            continue
        if len(tag) > MAX_TAG_LENGTH or any(ord(c) < 32 for c in tag):
            raise HTTPException(422, 'library_tag_length')
        if tag.casefold() not in seen:
            seen.add(tag.casefold()); result.append(tag)
    if len(result) > MAX_TAGS:
        raise HTTPException(422, 'library_tag_count')
    return result


def validate_personal(db, user_id, tags, exclude_id=None):
    if user_id is None:
        return
    db.query(User.id).filter(User.id == user_id).with_for_update().first()
    rows = db.query(Document.id, Document.tags).filter(Document.user_id == user_id, Document.scope == 'personal').all()
    before = {tag.casefold() for _, values in rows for tag in values or []}
    used = {tag.casefold() for doc_id, values in rows if doc_id != exclude_id for tag in values or []}
    after = used | {tag.casefold() for tag in tags}
    # Legacy over-limit collections may reuse/remove tags without being locked out.
    if len(after) > MAX_PERSONAL_TAGS and not after.issubset(before):
        raise HTTPException(422, 'library_personal_tag_limit')
