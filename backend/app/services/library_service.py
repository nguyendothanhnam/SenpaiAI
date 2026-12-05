import io
import logging
import re
import random
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..models import schemas
from ..models.database import Document
from .vector_db import chroma_service
from .document_access import visible_documents, permissions
from .library_extract import MAX_FILE_BYTES, MAX_TEXT, clean_text, decode_text, error, fetch_public


DEFAULT_TYPES = ["vocabulary", "kanji", "grammar", "conversation", "lesson", "culture", "example"]
JLPT_LEVELS = ["N5", "N4", "N3", "N2", "N1"]
FETCH_TIMEOUT_SECONDS = 10
MAX_FETCHED_CONTENT_LENGTH = 50000
logger = logging.getLogger(__name__)


class LibraryService:
    def list_documents(
        self,
        db: Session,
        document_type: Optional[str] = None,
        jlpt_level: Optional[str] = None,
        tag: Optional[str] = None,
        limit: int = 24,
        offset: int = 0,
        sort: str = "newest",
        user_id: int | None = None,
        scope: str = "all",
        language: str | None = None,
    ) -> tuple[list[Document], int]:
        try:
            query = self._filtered_query(db, document_type, jlpt_level, tag, user_id=user_id, scope=scope)
            total = query.count()

            from .library_query import ordered
            return ordered(query.all(), sort, language)[offset:offset + limit], total
        except Exception as exc:
            logger.exception("[Library] failed to load documents: %s", exc)
            db.rollback()
            raise HTTPException(status_code=503, detail="library_unavailable") from exc

    def get_document(self, db: Session, document_id: int, *, user_id: int | None = None) -> Document:
        document = db.query(Document).filter(visible_documents(user_id), Document.id == document_id).first()
        if not document:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
        return document

    def create_document(self, db: Session, payload: schemas.DocumentCreate, *, user_id: int | None = None) -> Document:
        self._validate_payload(payload.title, payload.content, payload.document_type, payload.jlpt_level)
        from .library_tags import normalized, validate_personal
        tags = normalized(payload.tags)
        validate_personal(db, user_id, tags)
        document = Document(
            user_id=user_id,
            scope="personal" if user_id is not None else "system",
            title=payload.title.strip(),
            content=payload.content.strip(),
            document_type=payload.document_type.strip(),
            jlpt_level=payload.jlpt_level,
            tags=tags,
            source_url=payload.source_url,
        )
        db.add(document)
        db.commit()
        db.refresh(document)
        indexing_warning = self._index_document(db, document)
        if indexing_warning:
            document.indexing_warning = indexing_warning
        return document

    def update_document(self, db: Session, document_id: int, payload: schemas.DocumentUpdate, *, user_id: int | None = None) -> Document:
        document = self.get_document(db, document_id, user_id=user_id)
        if not permissions(document, user_id)["can_edit"]:
            raise HTTPException(403, "library_system_read_only")
        update_data = payload.model_dump(exclude_unset=True)

        next_title = update_data.get("title", document.title)
        next_content = update_data.get("content", document.content)
        next_type = update_data.get("document_type", document.document_type)
        next_jlpt = update_data.get("jlpt_level", document.jlpt_level)
        self._validate_payload(next_title, next_content, next_type, next_jlpt)

        if "tags" in update_data:
            from .library_tags import normalized, validate_personal
            update_data["tags"] = normalized(update_data["tags"])
            validate_personal(db, user_id, update_data["tags"], document_id)
        for key, value in update_data.items():
            if isinstance(value, str):
                value = value.strip()
            setattr(document, key, value or None if key in {"source_url", "jlpt_level"} else value)

        db.commit()
        db.refresh(document)
        indexing_warning = self._index_document(db, document)
        if indexing_warning:
            document.indexing_warning = indexing_warning
        return document

    def delete_document(self, db: Session, document_id: int, *, user_id: int | None = None) -> None:
        document = self.get_document(db, document_id, user_id=user_id)
        if not permissions(document, user_id)["can_edit"]:
            raise HTTPException(403, "library_system_read_only")
        chroma_service.delete_document(str(document_id))
        db.delete(document)
        db.commit()

    def search_documents(self, db, query, document_type=None, jlpt_level=None, limit=24, offset=0,
                         language=None, user_id=None, scope='all', tag=None, mode='semantic', sort='relevance', include_total=False):
        from .library_query import search_page
        result = search_page(self, db, query, document_type, jlpt_level, limit, offset, language, user_id, scope, tag, mode, sort)
        return result if include_total else result[0]

    def categories(self, db: Session, *, user_id: int | None = None, scope: str = "all") -> schemas.LibraryCategoriesResponse:
        existing_types = [
            row[0]
            for row in db.query(Document.document_type).filter(visible_documents(user_id, scope))
            .filter(Document.document_type.isnot(None))
            .distinct()
            .order_by(Document.document_type.asc())
            .all()
        ]
        jlpt_levels = [
            row[0]
            for row in db.query(Document.jlpt_level).filter(visible_documents(user_id, scope))
            .filter(Document.jlpt_level.isnot(None))
            .distinct()
            .all()
        ]
        ordered_jlpt = [level for level in JLPT_LEVELS if level in jlpt_levels]

        visible_tags = sorted({tag for (tags,) in db.query(Document.tags).filter(visible_documents(user_id, scope)) for tag in tags or []}, key=str.casefold)
        own_tags = sorted({tag for (tags,) in db.query(Document.tags).filter(visible_documents(user_id, 'mine')) for tag in tags or []}, key=str.casefold)
        return schemas.LibraryCategoriesResponse(
            tags=visible_tags, personal_tags=own_tags,
            document_types=[doc_type for doc_type in DEFAULT_TYPES if doc_type in existing_types] or DEFAULT_TYPES,
            jlpt_levels=ordered_jlpt or JLPT_LEVELS,
        )

    def stats(self, db: Session, *, user_id: int | None = None, scope: str = "all") -> schemas.LibraryStatsResponse:
        try:
            doc_type_counts = db.query(Document.document_type, func.count(Document.id)).filter(visible_documents(user_id, scope)).group_by(Document.document_type).all()
            jlpt_counts = (
                db.query(Document.jlpt_level, func.count(Document.id)).filter(visible_documents(user_id, scope))
                .filter(Document.jlpt_level.isnot(None))
                .group_by(Document.jlpt_level)
                .all()
            )
            total_documents = db.query(Document).filter(visible_documents(user_id, scope)).count()
        except Exception as exc:
            logger.exception("[Library] failed to load stats: %s", exc)
            db.rollback()
            raise HTTPException(status_code=503, detail="library_unavailable") from exc

        try:
            chroma_stats = chroma_service.get_collection_stats(user_id=user_id, scope=scope, document_ids={str(row[0]) for row in db.query(Document.id).filter(visible_documents(user_id, scope))})
        except Exception as exc:
            logger.exception("[Library] failed to load vector stats: %s", exc)
            chroma_stats = {}

        documents_by_type = {str(key): int(count) for key, count in doc_type_counts if key}
        documents_by_jlpt = {str(key): int(count) for key, count in jlpt_counts if key}

        return schemas.LibraryStatsResponse(
            total_documents=total_documents,
            document_types=documents_by_type,
            jlpt_levels=documents_by_jlpt,
            vector_chunks=int(chroma_stats.get("vector_chunks") or chroma_stats.get("total_documents") or 0),
        )

    def empty_stats(self) -> schemas.LibraryStatsResponse:
        return schemas.LibraryStatsResponse(
            total_documents=0,
            document_types={},
            jlpt_levels={},
            vector_chunks=0,
        )

    def vocabulary_matching_pairs(self, db: Session, jlpt_level: Optional[str] = None, count: int = 6) -> list[dict]:
        from ..models.database import Vocabulary
        from .vocabulary_text import display_meaning

        query = db.query(Vocabulary)
        if jlpt_level and jlpt_level.lower() != "all":
            query = query.filter(Vocabulary.jlpt_level == jlpt_level.upper())
        rows = query.limit(200).all()
        pairs = []
        seen_words, seen_meanings = set(), set()
        for row in rows:
            word = row.japanese_word
            meaning = display_meaning(row)
            if not word or not meaning or word in seen_words or meaning in seen_meanings:
                continue
            seen_words.add(word)
            seen_meanings.add(meaning)
            reading = row.reading or ""
            pairs.append(
                {
                    "id": word,
                    "left": word,
                    "right": f"（{reading}）{meaning}" if reading else meaning,
                    "reading": reading,
                    "meaning": meaning,
                    "jlpt": row.jlpt_level,
                }
            )
        random.shuffle(pairs)
        return pairs[: max(2, min(count, len(pairs)))]

    def fetch_url_content(self, url: str, document_type='lesson', extraction_mode='full') -> dict[str, str]:
        source_url = (url or "").strip()
        parsed_url = urlparse(source_url)
        if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Only http:// and https:// URLs are supported")

        html, final_url = fetch_public(source_url)
        from .library_html import extract_page
        title, content, warnings = extract_page(html, final_url, document_type, extraction_mode)
        if len(content) > MAX_TEXT:
            error("library_content_too_long", 413)
        if not content:
            error("library_url_empty")
        return {"title": title or parsed_url.netloc, "content": content, "source_url": final_url,
                "extraction_mode": extraction_mode, "warnings": warnings}

    def extract_file_content(self, filename: str, file_bytes: bytes) -> tuple[str, str]:
        """Extract title and text content from uploaded file (.pdf, .docx, .doc, .txt, .md)."""
        if len(file_bytes) > MAX_FILE_BYTES:
            error("library_file_too_large", 413)
        suffix = Path(filename).suffix.lower()
        title = Path(filename).stem.replace("_", " ").strip()
        content = ""

        if suffix == ".pdf":
            try:
                import pypdf
                reader = pypdf.PdfReader(io.BytesIO(file_bytes))
                extracted_pages = []
                for page in reader.pages:
                    page_text = page.extract_text(extraction_mode="layout") or page.extract_text() or ""
                    if page_text.strip():
                        extracted_pages.append(page_text.strip())
                content = "\n\n".join(extracted_pages)
                if reader.metadata and reader.metadata.title:
                    meta_title = str(reader.metadata.title).strip()
                    if meta_title:
                        title = meta_title
            except Exception as exc:
                logger.warning("Failed to parse library PDF (%s)", type(exc).__name__)
                error("library_pdf_invalid")

        elif suffix in [".docx", ".doc"]:
            try:
                import docx
                doc = docx.Document(io.BytesIO(file_bytes))
                paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
                for table in doc.tables:
                    for row in table.rows:
                        row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                        if row_text:
                            paragraphs.append(row_text)
                content = "\n\n".join(paragraphs)
            except Exception:
                error("library_word_invalid")

        elif suffix in [".txt", ".md", ".csv", ".json"]:
            content = decode_text(file_bytes)

        else:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Định dạng file '{suffix}' không được hỗ trợ. Vui lòng tải lên PDF, DOC, DOCX, TXT, hoặc MD.",
            )

        content = clean_text(content)
        if len(content) > MAX_TEXT:
            error("library_content_too_long", 413)
        if not content:
            error("library_pdf_scanned" if suffix == ".pdf" else "library_file_empty")

        return title, content

    def _filtered_query(
        self,
        db: Session,
        document_type: Optional[str] = None,
        jlpt_level: Optional[str] = None,
        tag: Optional[str] = None,
        *, user_id: int | None = None, scope: str = "all",
    ):
        query = db.query(Document).filter(visible_documents(user_id, scope))
        if document_type:
            query = query.filter(Document.document_type == document_type)
        if jlpt_level:
            query = query.filter(Document.jlpt_level == jlpt_level)
        if tag:
            from .library_query import tag_clause
            query = query.filter(tag_clause(db, tag))
        return query

    def _keyword_ids(
        self,
        db: Session,
        query: str,
        document_type: Optional[str],
        jlpt_level: Optional[str],
        limit: int,
        *, user_id: int | None = None, scope: str = "all",
    ) -> list[int]:
        pattern = f"%{query}%"
        db_query = db.query(Document.id).filter(visible_documents(user_id, scope)).filter(or_(Document.title.ilike(pattern), Document.content.ilike(pattern)))
        if document_type:
            db_query = db_query.filter(Document.document_type == document_type)
        if jlpt_level:
            db_query = db_query.filter(Document.jlpt_level == jlpt_level)
        return [row[0] for row in db_query.order_by(Document.created_at.desc()).limit(limit).all()]

    def _index_document(self, db: Session, document: Document) -> str | None:
        try:
            chunk_ids = chroma_service.add_documents(
                [
                    {
                        "id": document.id,
                        "scope": document.scope,
                        "user_id": document.user_id,
                        "title": document.title,
                        "content": document.content,
                        "document_type": document.document_type,
                        "jlpt_level": document.jlpt_level or "",
                        "tags": document.tags or [],
                        "source_url": document.source_url or "",
                    }
                ]
            )
            if not chunk_ids:
                return "ChromaDB indexing failed but document was saved"
            document.embedding_id = chunk_ids[0]
            document.chunk_index = 0
            db.commit()
            db.refresh(document)
            return None
        except Exception as exc:
            logger.warning("[Library] failed to index document %s: %s", document.id, exc)
            return "ChromaDB indexing failed but document was saved"

    def _normalize_tags(self, tags: list[str] | None) -> list[str]:
        normalized = []
        for tag in tags or []:
            cleaned = tag.strip()
            if cleaned and cleaned not in normalized:
                normalized.append(cleaned)
        return normalized

    def _validate_payload(self, title: str | None, content: str | None, document_type: str | None, jlpt_level: str | None) -> None:
        if not title or not title.strip():
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title is required")
        if not content or not content.strip():
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Content is required")
        if not document_type or not document_type.strip():
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Document type is required")
        if document_type not in DEFAULT_TYPES:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid document type")
        if jlpt_level and jlpt_level not in JLPT_LEVELS:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid JLPT level")

    def _preview(self, content: str) -> str:
        compact = " ".join(content.split())
        return compact[:150]

    def _extract_readable_text(self, html: str, source_url: str) -> tuple[str, str]:
        from .library_html import extract_page
        title, content, _ = extract_page(html, source_url)
        return title, content

    def _clean_text(self, value: str) -> str:
        return re.sub(r"\s+", " ", value or "").strip()


library_service = LibraryService()
