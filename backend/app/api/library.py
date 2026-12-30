from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..models.database import User
from ..models.schemas import (
    Document as DocumentSchema,
    DocumentCreate,
    DocumentFetchUrlRequest,
    DocumentFetchUrlResponse,
    DocumentListResponse,
    DocumentParseFileResponse,
    DocumentSearchRequest,
    DocumentUpdate,
    GrammarDocumentSuggestionsRequest,
    LibraryCategoriesResponse,
    LibrarySearchResponse,
    LibraryStatsResponse,
)
from ..services.library_service import library_service
from ..services.document_access import present
from ..services.library_extract import MAX_FILE_BYTES, error
from starlette.concurrency import run_in_threadpool
from ..services.library_localization import localize_document

router = APIRouter(prefix="/library", tags=["library"])
api_router = APIRouter(prefix="/api/library", tags=["library"])


@router.post('/grammar-suggestions', response_model=DocumentListResponse)
@api_router.post('/grammar-suggestions', response_model=DocumentListResponse)
async def grammar_document_suggestions(
    request: GrammarDocumentSuggestionsRequest,
    current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db),
    language: Optional[Literal['vi', 'en']] = None,
):
    from ..services.library_query import grammar_suggestions
    rows, total = grammar_suggestions(library_service, db, request.query, request.patterns,
        current_user.id, request.limit, request.offset, language)
    return DocumentListResponse(items=[localize_document(present(row, current_user.id), language) for row in rows],
        total=total, limit=request.limit, offset=request.offset)


def _current_user_dependency(current_user: User = Depends(get_current_active_user)) -> User:
    return current_user


@router.get("/quiz")
async def get_library_quiz(
    mode: str = Query(default="vocabulary_matching_grid", pattern="^vocabulary_matching_grid$"),
    jlpt: str = Query(default="all", pattern="^(N5|N4|N3|N2|N1|all|ALL|n5|n4|n3|n2|n1)$"),
    count: int = Query(default=6, ge=2, le=12),
    db: Session = Depends(get_db),
):
    """Return library vocabulary pairs for card matching minigames."""
    del mode
    return {"pairs": library_service.vocabulary_matching_pairs(db, jlpt_level=jlpt, count=count)}


@router.post("/fetch-url", response_model=DocumentFetchUrlResponse)
@api_router.post("/fetch-url", response_model=DocumentFetchUrlResponse)
async def fetch_document_url(
    payload: DocumentFetchUrlRequest,
    current_user: User = Depends(_current_user_dependency),
):
    """Fetch a URL and return readable text for the Add Document form."""
    del current_user
    return await run_in_threadpool(library_service.fetch_url_content, payload.url, payload.document_type, payload.extraction_mode)


@router.post("/parse-file", response_model=DocumentParseFileResponse)
@api_router.post("/parse-file", response_model=DocumentParseFileResponse)
async def parse_document_file(
    file: UploadFile = File(...),
    current_user: User = Depends(_current_user_dependency),
):
    """Parse uploaded file (PDF, DOC, DOCX, TXT, MD) and return extracted title and content."""
    del current_user
    file_bytes = await file.read(MAX_FILE_BYTES + 1)
    if len(file_bytes) > MAX_FILE_BYTES:
        error("library_file_too_large", 413)
    title, content = await run_in_threadpool(library_service.extract_file_content, file.filename or "uploaded_document", file_bytes)
    return DocumentParseFileResponse(title=title, content=content, file_name=file.filename or "")


@router.post("/upload", response_model=DocumentSchema, status_code=status.HTTP_201_CREATED)
@api_router.post("/upload", response_model=DocumentSchema, status_code=status.HTTP_201_CREATED)
async def upload_document_file(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    document_type: str = Form("vocabulary"),
    jlpt_level: Optional[str] = Form(None),
    tags: Optional[str] = Form(""),
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Directly upload a document file (PDF, Word, etc.), parse, save to DB and index to ChromaDB."""
    file_bytes = await file.read(MAX_FILE_BYTES + 1)
    if len(file_bytes) > MAX_FILE_BYTES:
        error("library_file_too_large", 413)
    extracted_title, content = await run_in_threadpool(library_service.extract_file_content, file.filename or "uploaded_document", file_bytes)
    doc_title = title.strip() if title and title.strip() else extracted_title

    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []

    payload = DocumentCreate(
        title=doc_title,
        content=content,
        document_type=document_type,
        jlpt_level=jlpt_level if jlpt_level and jlpt_level.strip() else None,
        tags=tag_list,
        source_url=file.filename,
    )
    return present(library_service.create_document(db, payload, user_id=current_user.id), current_user.id)


@router.get("/documents", response_model=DocumentListResponse)
@api_router.get("/documents", response_model=DocumentListResponse)
async def get_documents(
    document_type: Optional[str] = None,
    jlpt_level: Optional[str] = None,
    tag: Optional[str] = None,
    sort: Literal["newest", "oldest", "alphabetical", "alphabetical_desc", "relevance"] = "newest",
    scope: Literal["all", "mine", "system"] = "all",
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0),
    language: Optional[Literal['vi', 'en']] = None,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """List PostgreSQL documents with filters, sorting, and pagination."""
    documents, total = library_service.list_documents(
        db,
        document_type=document_type,
        jlpt_level=jlpt_level,
        tag=tag,
        sort=sort,
        limit=limit,
        offset=offset,
        user_id=current_user.id, scope=scope, language=language,
    )
    items = [localize_document(present(document, current_user.id), language) for document in documents]
    return DocumentListResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/documents/{document_id}", response_model=DocumentSchema)
@api_router.get("/documents/{document_id}", response_model=DocumentSchema)
async def get_document(
    document_id: int,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
    language: Optional[Literal['vi', 'en']] = None,
):
    """Get one document from PostgreSQL."""
    document = present(library_service.get_document(db, document_id, user_id=current_user.id), current_user.id)
    return localize_document(document, language)


@router.post("/documents", response_model=DocumentSchema, status_code=status.HTTP_201_CREATED)
@api_router.post("/documents", response_model=DocumentSchema, status_code=status.HTTP_201_CREATED)
async def create_document(
    payload: DocumentCreate,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Create a document, then chunk and index it in ChromaDB."""
    return present(library_service.create_document(db, payload, user_id=current_user.id), current_user.id)


@router.put("/documents/{document_id}", response_model=DocumentSchema)
@api_router.put("/documents/{document_id}", response_model=DocumentSchema)
async def update_document(
    document_id: int,
    payload: DocumentUpdate,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Update PostgreSQL document data and refresh ChromaDB chunks."""
    return present(library_service.update_document(db, document_id, payload, user_id=current_user.id), current_user.id)


@router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
@api_router.delete("/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    document_id: int,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Delete a document and all ChromaDB chunks."""
    library_service.delete_document(db, document_id, user_id=current_user.id)
    return None


@router.post("/search", response_model=LibrarySearchResponse)
@api_router.post("/search", response_model=LibrarySearchResponse)
async def search_documents(
    request: DocumentSearchRequest,
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
    language: Optional[Literal['vi', 'en']] = None,
):
    """Semantic document search backed by ChromaDB, with keyword fallback."""
    results, total, fallback = library_service.search_documents(
        db,
        query=request.query,
        document_type=request.document_type,
        jlpt_level=request.jlpt_level,
        limit=request.limit,
        offset=request.offset,
        language=language,
        user_id=current_user.id, scope=request.scope, tag=request.tag, mode=request.mode, sort=request.sort, include_total=True,
    )
    return LibrarySearchResponse(results=[localize_document(document, language) for document in results], total=total, fallback_used=fallback)


@router.get("/categories", response_model=LibraryCategoriesResponse)
@api_router.get("/categories", response_model=LibraryCategoriesResponse)
async def get_document_categories(
    scope: Literal["all", "mine", "system"] = "all",
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Return dynamic document type and JLPT filter values."""
    return library_service.categories(db, user_id=current_user.id, scope=scope)


@router.get("/stats", response_model=LibraryStatsResponse)
@api_router.get("/stats", response_model=LibraryStatsResponse)
async def get_library_stats(
    scope: Literal["all", "mine", "system"] = "all",
    current_user: User = Depends(_current_user_dependency),
    db: Session = Depends(get_db),
):
    """Return dashboard stats from PostgreSQL and ChromaDB."""
    return library_service.stats(db, user_id=current_user.id, scope=scope)
