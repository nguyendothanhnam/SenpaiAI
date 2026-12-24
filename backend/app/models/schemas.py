from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from typing import Optional, List, Dict, Any
from datetime import datetime
from uuid import UUID
from typing import Literal


# User Schemas
class UserBase(BaseModel):
    email: EmailStr
    username: str


class UserCreate(UserBase):
    username: str = Field(min_length=3, max_length=20, pattern=r'^[a-zA-Z0-9_]+$')
    password: str = Field(min_length=6)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserAvatar(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    avatar_type: Literal["initials", "preset", "upload"] | None = None
    avatar_code: str | None = None
    avatar_color: str | None = None
    avatar_updated_at: datetime | None = None
    avatar_asset_path: str | None = None


class AvatarUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["initials", "preset"]
    code: str | None = Field(default=None, min_length=1, max_length=32)
    color: str | None = Field(default=None, min_length=1, max_length=16)


class AvatarUnlock(BaseModel):
    kind: Literal["free", "badge", "shop"]
    key: str | None


class AvatarPreset(BaseModel):
    code: str
    names: dict[Literal["vi", "en", "ja"], str]
    group: Literal["nature", "scenery", "objects"]
    asset_path: str
    unlock: AvatarUnlock
    unlocked: bool


class AvatarUploadPolicy(BaseModel):
    enabled: bool
    max_bytes: int
    max_pixels: int
    max_dimension: int
    max_zoom: int


class AvatarCatalog(BaseModel):
    presets: list[AvatarPreset]
    colors: list[str]
    upload: AvatarUploadPolicy


class User(UserBase, UserAvatar):
    id: int
    role: Literal["user", "admin"] = "user"
    is_active: bool
    current_jlpt_level: Optional[str] = "N5"
    learning_goals: Optional[List[str]] = Field(default_factory=list)
    exercise_points: Optional[int] = 0
    created_at: datetime
    updated_at: Optional[datetime] = None
    ui_language: Optional[Literal["vi", "en"]] = None

    @field_validator("learning_goals", mode="before")
    @classmethod
    def set_learning_goals(cls, v):
        if v is None:
            return []
        if isinstance(v, list):
            return v
        return []


class UserUpdate(BaseModel):
    username: Optional[str] = None
    current_jlpt_level: Optional[str] = Field(
        default=None,
        description="Compatibility field: accepts only the existing value. Change the level by completing and confirming a placement assessment.",
    )
    learning_goals: Optional[List[str]] = None
    ui_language: Optional[Literal["vi", "en"]] = None


# Token Schemas
class Token(BaseModel):
    access_token: str
    token_type: str
    expires_in: Optional[int] = None
    refresh_token: Optional[str] = None
    refresh_expires_at: Optional[datetime] = None


class TokenData(BaseModel):
    email: Optional[str] = None


# Chat Schemas
class ChatMessage(BaseModel):
    message: str
    context: Optional[str] = None
    jlpt_level: Optional[str] = None
    conversation_id: Optional[UUID] = None
    response_language: Optional[Literal["vi", "en"]] = None


class ChatResponse(BaseModel):
    answer: str
    jlpt_level: Optional[str] = None
    grammar_points: Optional[List[Dict[str, Any]]] = None
    translation: Optional[str] = None
    sources: Optional[List[Dict[str, Any]]] = None  # Changed to Any to allow numbers in relevance
    response_time: float
    conversation_id: Optional[UUID] = None


class ChatHistory(BaseModel):
    id: int
    question: str
    answer: str
    jlpt_level: Optional[str] = None
    grammar_points: Optional[List[Dict[str, Any]]] = None
    translation: Optional[str] = None
    sources: Optional[List[Dict[str, Any]]] = None  # Changed from Dict[str, str] to Dict[str, Any] to allow numbers
    input_mode: Optional[str] = "text"
    conversation_id: Optional[UUID] = None
    scenario: Optional[str] = None
    feedback: Optional[Dict[str, Any]] = None
    created_at: datetime

    model_config = {
        "from_attributes": True
    }


class ChatFolderCreate(BaseModel):
    name: str


class ChatFolderUpdate(BaseModel):
    name: str


class ChatFolderOrder(BaseModel):
    folder_ids: List[UUID]


class ChatConversationCreate(BaseModel):
    title: Optional[str] = None
    mode: Literal["text", "voice"] = "text"
    folder_id: Optional[UUID] = None


class ChatConversationRename(BaseModel):
    title: str


class ChatConversationPin(BaseModel):
    is_pinned: bool


class ChatConversationFolder(BaseModel):
    folder_id: Optional[UUID] = None


# Grammar Analysis Schemas
class GrammarAnalysisRequest(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    include_translation: bool = False
    response_language: Optional[Literal['vi', 'en']] = None
    stage: Literal['rules', 'full'] = 'full'


class GrammarAnalysisResponse(BaseModel):
    text: str
    analysis_status: Literal['complete', 'partial'] = 'complete'
    analysis_note: Optional[str] = None
    analysis_source: Optional[str] = None
    ai_status: Optional[str] = None
    difficulty_details: Optional[Dict[str, Any]] = None
    translation_check: Optional[Dict[str, Any]] = None
    timings_ms: Dict[str, Any] = Field(default_factory=dict)
    jlpt_level: str
    sentence_meaning: Optional[str] = None
    vocabulary: List[Dict[str, Any]] = Field(default_factory=list)
    grammar_patterns: List[Dict[str, Any]] = Field(default_factory=list)
    grammar_points: List[Dict[str, Any]]
    translation: Optional[str] = None
    difficulty_score: float
    suggestions: List[str]


# Translation Schemas
class GrammarTranslationReportRequest(BaseModel):
    text: str=Field(min_length=1,max_length=6000)
    translation: str=Field(min_length=1,max_length=12000)
    comment: str=Field(default='',max_length=1000)


class TranslationRequest(BaseModel):
    text: str
    source_lang: str  # "ja" or "vi"
    target_lang: str  # "ja" or "vi"


class TranslationResponse(BaseModel):
    original_text: str
    translated_text: str
    source_lang: str
    target_lang: str
    confidence: float


# Document Schemas
class Document(BaseModel):
    scope: Literal["system", "personal"] = "system"
    is_mine: bool = False
    can_edit: bool = False
    can_delete: bool = False
    id: int
    title: str
    content: str
    document_type: str
    jlpt_level: Optional[str]
    tags: List[str] = Field(default_factory=list)
    source_url: Optional[str]
    created_at: datetime
    updated_at: Optional[datetime] = None
    embedding_id: Optional[str] = None
    chunk_index: Optional[int] = None
    relevance_score: Optional[float] = None
    indexing_warning: Optional[str] = None

    class Config:
        from_attributes = True


class DocumentSearchRequest(BaseModel):
    mode: Literal['title', 'content', 'semantic'] = 'semantic'
    sort: Literal['newest', 'oldest', 'alphabetical', 'alphabetical_desc', 'relevance'] = 'relevance'
    tag: Optional[str] = Field(default=None, max_length=40)
    scope: Literal["all", "mine", "system"] = "all"
    query: str = Field(..., min_length=1)
    document_type: Optional[str] = None
    jlpt_level: Optional[str] = None
    limit: int = Field(default=10, ge=1, le=100)
    offset: int = Field(default=0, ge=0)


class GrammarDocumentSuggestionsRequest(BaseModel):
    query: str = Field(default='', max_length=5000)
    patterns: List[str] = Field(default_factory=list, max_length=30)
    limit: int = Field(default=24, ge=1, le=100)
    offset: int = Field(default=0, ge=0)


class DocumentSearchResult(BaseModel):
    scope: Literal["system", "personal"] = "system"
    is_mine: bool = False
    can_edit: bool = False
    can_delete: bool = False
    id: int
    title: str
    document_type: str
    jlpt_level: Optional[str] = None
    content_preview: str
    content: str
    tags: List[str] = Field(default_factory=list)
    source_url: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    embedding_id: Optional[str] = None
    chunk_index: Optional[int] = None
    relevance_score: float = Field(..., ge=0, le=1)


class LibrarySearchResponse(BaseModel):
    results: List[DocumentSearchResult]
    total: int = 0
    fallback_used: bool = False


class DocumentListResponse(BaseModel):
    items: List[Document]
    total: int
    limit: int
    offset: int


class LibraryCategoriesResponse(BaseModel):
    tags: List[str] = Field(default_factory=list)
    personal_tags: List[str] = Field(default_factory=list)
    document_types: List[str]
    jlpt_levels: List[str]


class LibraryStatsResponse(BaseModel):
    total_documents: int
    document_types: Dict[str, int] = Field(default_factory=dict)
    jlpt_levels: Dict[str, int] = Field(default_factory=dict)
    vector_chunks: int


class DocumentFetchUrlRequest(BaseModel):
    document_type: Literal['vocabulary', 'grammar', 'kanji', 'conversation', 'lesson', 'culture', 'example'] = 'lesson'
    extraction_mode: Literal['full', 'selected'] = 'full'
    url: str = Field(..., min_length=1)


class DocumentFetchUrlResponse(BaseModel):
    extraction_mode: str = 'full'
    warnings: List[str] = Field(default_factory=list)
    title: str
    content: str
    source_url: str


class DocumentParseFileResponse(BaseModel):
    title: str
    content: str
    file_name: str


class DocumentCreate(BaseModel):
    title: str
    content: str
    document_type: str
    jlpt_level: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
    source_url: Optional[str] = None

    @field_validator("document_type")
    @classmethod
    def validate_document_type(cls, value: str) -> str:
        allowed = {"vocabulary", "grammar", "kanji", "conversation", "lesson", "culture", "example"}
        if value not in allowed:
            raise ValueError("Invalid document type")
        return value

    @field_validator("source_url")
    @classmethod
    def validate_source_url(cls, value: Optional[str]) -> Optional[str]:
        if not value:
            return value
        return value.strip()


class DocumentUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    document_type: Optional[str] = None
    jlpt_level: Optional[str] = None
    tags: Optional[List[str]] = None
    source_url: Optional[str] = None

    @field_validator("document_type")
    @classmethod
    def validate_update_document_type(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return value
        allowed = {"vocabulary", "grammar", "kanji", "conversation", "lesson", "culture", "example"}
        if value not in allowed:
            raise ValueError("Invalid document type")
        return value

    @field_validator("source_url")
    @classmethod
    def validate_update_source_url(cls, value: Optional[str]) -> Optional[str]:
        if not value:
            return value
        return value.strip()


JlptLevel = Literal["N5", "N4", "N3", "N2", "N1"]
KanjiReadingType = Literal["onyomi", "kunyomi"]


class KanjiReadingBase(BaseModel):
    reading_type: KanjiReadingType
    reading: str = Field(..., min_length=1)
    romaji: Optional[str] = None


class KanjiReadingCreate(KanjiReadingBase):
    pass


class KanjiReading(KanjiReadingBase):
    id: int

    class Config:
        from_attributes = True


class KanjiExampleBase(BaseModel):
    sentence: str = Field(..., min_length=1)
    reading: str = Field(..., min_length=1)
    romaji: Optional[str] = None
    meaning_vi: Optional[str] = None


class KanjiExampleCreate(KanjiExampleBase):
    pass


class KanjiExample(KanjiExampleBase):
    id: int

    class Config:
        from_attributes = True


class KanjiCreate(BaseModel):
    character: str = Field(..., min_length=1, max_length=1)
    meaning_vi: str = Field(..., min_length=1)
    jlpt_level: JlptLevel
    stroke_count: Optional[int] = Field(default=None, gt=0)
    readings: List[KanjiReadingCreate] = Field(default_factory=list)
    examples: List[KanjiExampleCreate] = Field(default_factory=list)


class Kanji(BaseModel):
    id: int
    character: str
    meaning_vi: str
    jlpt_level: JlptLevel
    stroke_count: Optional[int] = None
    readings: List[KanjiReading] = Field(default_factory=list)
    examples: List[KanjiExample] = Field(default_factory=list)
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class VocabularyKanjiBrief(BaseModel):
    id: int
    character: str
    meaning_vi: str
    jlpt_level: JlptLevel

    class Config:
        from_attributes = True


class VocabularyCreate(BaseModel):
    word: str = Field(..., min_length=1)
    reading: str = Field(..., min_length=1)
    romaji: Optional[str] = None
    meaning_vi: str = Field(..., min_length=1)
    jlpt_level: JlptLevel
    part_of_speech: Optional[str] = None
    example_sentences: List[Any] = Field(default_factory=list)
    kanji_ids: List[int] = Field(default_factory=list)


class Vocabulary(BaseModel):
    id: int
    word: str
    reading: str
    romaji: Optional[str] = None
    meaning_vi: str
    jlpt_level: JlptLevel
    part_of_speech: Optional[str] = None
    example_sentences: List[Any] = Field(default_factory=list)
    related_kanji: List[VocabularyKanjiBrief] = Field(default_factory=list)
    created_at: datetime
    updated_at: Optional[datetime] = None


class VocabularyListResponse(BaseModel):
    items: List[Vocabulary]
    total: int
    limit: int
    offset: int


class KanjiListResponse(BaseModel):
    items: List[Kanji]
    total: int
    limit: int
    offset: int


class KanjiStrokePoint(BaseModel):
    x: float
    y: float
    timestamp: Optional[int] = None
    time: Optional[int] = None
    pressure: Optional[float] = Field(default=0.5, ge=0, le=1)
    strokeId: Optional[Any] = None


class KanjiRecognitionRequest(BaseModel):
    image_data: Optional[str] = None
    strokes: Optional[List[List[KanjiStrokePoint]]] = None
    target_kanji: Optional[str] = None
    jlpt_level: Optional[JlptLevel] = None
    lookup_mode: bool = False
    cnn_only: bool = False
    expected_strokes: Optional[int] = Field(default=None,ge=1,le=50)


class KanjiCorrectionRequest(BaseModel):
    image_data: str = Field(..., min_length=1)
    strokes: List[List[KanjiStrokePoint]] = Field(default_factory=list)
    predicted_kanji: Optional[str] = None
    correct_kanji: str = Field(..., min_length=1, max_length=1)
    jlpt_level: Optional[JlptLevel] = None


class KanjiRecognitionPrediction(BaseModel):
    model_config = {"protected_namespaces": ()}
    kanji: str
    confidence: float = Field(..., ge=0, le=1)
    meaning: str = "Unknown"
    onyomi: List[str] = Field(default_factory=list)
    kunyomi: List[str] = Field(default_factory=list)
    strokes: Optional[int] = None
    stroke_count: Optional[int] = None
    jlpt: Optional[JlptLevel] = None
    radical: Optional[str] = None
    structure: Optional[str] = None
    reason: Optional[str] = None
    reasons: List[str] = Field(default_factory=list)
    model_confidence: Optional[float] = None
    geometry_score: Optional[float] = None


class KanjiRecognitionResponse(BaseModel):
    success: bool = True
    predictions: List[KanjiRecognitionPrediction]
    engine: str
    isDemo: bool = False
    sample_id: Optional[str] = None
    message: Optional[str] = None
    low_confidence: bool = False
    score_kind: str = 'ranking'


class KanjiModelInfoResponse(BaseModel):
    model_config = {"protected_namespaces": ()}

    engine: str
    available: bool = False
    model_loaded: bool
    total_classes: int = 0
    classes_count: int
    model_path: Optional[str] = None
    label_map_path: Optional[str] = None
    missing_files: List[str] = Field(default_factory=list)
    message: Optional[str] = None
    supported_jlpt: List[JlptLevel]
    supported_kanji: List[str]
    dictionary_classes: int = 0


class KanjiVGStroke(BaseModel):
    index: int
    path: str
    type: Optional[str] = None


class KanjiVGStrokeData(BaseModel):
    kanji: str
    viewBox: str = "0 0 109 109"
    strokes: List[KanjiVGStroke] = Field(default_factory=list)
    stroke_count: int
    jlpt: Optional[JlptLevel] = None
    meaning_vi: Optional[str] = None
    onyomi: List[str] = Field(default_factory=list)
    kunyomi: List[str] = Field(default_factory=list)
    source: str = "KanjiVG"
    license: str = "CC BY-SA 3.0"
    source_url: str = "https://kanjivg.tagaini.net"


class KanjiVGMetadata(BaseModel):
    kanji: str
    stroke_count: int
    jlpt: Optional[JlptLevel] = None
    meaning_vi: Optional[str] = None
    onyomi: List[str] = Field(default_factory=list)
    kunyomi: List[str] = Field(default_factory=list)
    source: str = "KanjiVG"
    license: str = "CC BY-SA 3.0"
    source_url: str = "https://kanjivg.tagaini.net"


class SupportedKanjiVGResponse(BaseModel):
    kanji: List[str]
    total: int
    source: str = "KanjiVG"
    license: str = "CC BY-SA 3.0"
    source_url: str = "https://kanjivg.tagaini.net"


class DocumentSearchResponse(BaseModel):
    documents: List[Document]
    total_count: int
    query: str


# Learning Session Schemas
class LearningSession(BaseModel):
    id: int
    session_type: str
    topic: Optional[str]
    difficulty_level: Optional[str]
    duration_minutes: Optional[int]
    questions_answered: int
    correct_answers: int
    created_at: datetime
    completed_at: Optional[datetime]

    class Config:
        from_attributes = True


class LearningSessionCreate(BaseModel):
    session_type: str
    topic: Optional[str] = None
    difficulty_level: Optional[str] = None


class LearningSessionUpdate(BaseModel):
    duration_minutes: Optional[int] = None
    questions_answered: Optional[int] = None
    correct_answers: Optional[int] = None
    completed_at: Optional[datetime] = None


# Error Schemas
class ErrorResponse(BaseModel):
    detail: str
    error_code: Optional[str] = None
