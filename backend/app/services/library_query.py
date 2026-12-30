"""Library search semantics, exact JSON tags and stable ordering."""
import math
import unicodedata
from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import JSONB
from ..models.database import Document
from ..models import schemas
from .document_access import permissions
from .library_localization import localize_document, matching_sources
from .vector_db import chroma_service

SORTS = {'newest', 'oldest', 'alphabetical', 'alphabetical_desc', 'relevance'}


def tag_clause(db, tag):
    if db.bind.dialect.name == 'postgresql':
        return Document.tags.cast(JSONB).contains([tag])
    values = func.json_each(Document.tags).table_valued('key', 'value')
    return select(1).select_from(values).where(values.c.value == tag).exists()


def ordered(documents, sort, language=None, scores=None):
    def title(row):
        visible = localize_document(schemas.Document.model_validate(row), language).title
        return ''.join(c for c in unicodedata.normalize('NFKD', visible.casefold().replace('đ', 'd')) if not unicodedata.combining(c))
    if sort in ('alphabetical', 'alphabetical_desc'):
        return sorted(documents, key=lambda d: (title(d), d.id), reverse=sort == 'alphabetical_desc')
    if sort == 'relevance' and scores is not None:
        return sorted(documents, key=lambda d: (-scores.get(d.id, 0), d.id))
    return sorted(documents, key=lambda d: (d.created_at.isoformat() if d.created_at else '', d.id), reverse=sort != 'oldest')


def literal_pattern(value):
    return '%' + value.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'


def grammar_suggestions(service, db, query, patterns, user_id, limit=24, offset=0, language=None):
    import re
    terms = list(dict.fromkeys(term for value in [*patterns, query]
        for term in re.findall(r'[\u3040-\u30ff\u3400-\u9fff]+', value[:5000]) if term))
    if not terms:
        return [], 0
    base = service._filtered_query(db, 'grammar', user_id=user_id)
    clauses = [or_(Document.title.ilike(literal_pattern(term), escape='\\'), Document.content.ilike(literal_pattern(term), escape='\\')) for term in terms[:60]]
    rows = ordered(base.filter(or_(*clauses)).all(), 'alphabetical', language)
    return rows[offset:offset + limit], len(rows)


def search_page(service, db, query, document_type=None, jlpt_level=None, limit=24, offset=0,
                language=None, user_id=None, scope='all', tag=None, mode='semantic', sort='relevance'):
    base = service._filtered_query(db, document_type, jlpt_level, tag, user_id=user_id, scope=scope)
    if not query.strip():
        return [], 0, False
    scores, fallback = {}, False
    if mode == 'semantic':
        allowed = {str(row[0]) for row in base.with_entities(Document.id)}
        try:
            results = chroma_service.search_documents(query=query.strip(), n_results=len(allowed),
                user_id=user_id, scope=scope, document_ids=allowed) if allowed else []
        except Exception:
            results = []
        for result in results:
            raw = str(result.get('metadata', {}).get('document_id', ''))
            if raw not in allowed:
                continue
            score = float(result.get('similarity_score', 0))
            if math.isfinite(score):
                scores[int(raw)] = max(scores.get(int(raw), 0), max(0, min(1, score)))
        # Missing index: explicitly report keyword fallback instead of claiming a semantic score.
        fallback = not scores
    if mode != 'semantic' or fallback:
        pattern = literal_pattern(query.strip())
        fields = [Document.title] if mode == 'title' else [Document.content] if mode == 'content' else [Document.title, Document.content]
        matches = base.filter(or_(*(field.ilike(pattern, escape='\\') for field in fields))).all()
        scores = {document.id: 1.0 for document in matches}
    translated = matching_sources(query, language, field=mode)
    if translated:
        clauses = [and_(Document.title == title, Document.content.in_(contents)) for title, contents in translated]
        for row in base.filter(Document.scope == 'system', or_(*clauses)):
            scores[row.id] = 1.0
    # SQL remains the authority even if a vector service returns an invalid ID.
    records = base.filter(Document.id.in_(scores)).all() if scores else []
    records = ordered(records, sort, language, scores)
    total = len(records)
    items = []
    for row in records[offset:offset + limit]:
        data = schemas.Document.model_validate(row).model_dump()
        data.update(permissions(row, user_id), content_preview=service._preview(row.content), relevance_score=round(scores[row.id], 4))
        items.append(schemas.DocumentSearchResult(**data))
    return items, total, fallback
