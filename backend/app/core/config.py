from pydantic_settings import BaseSettings
from pydantic import Field
from typing import Optional
from pathlib import Path
import os

class Settings(BaseSettings):
    # Database
    database_url: str = "postgresql://senpai:123456@localhost:5432/senpai_db"
    seed_bundled_grammar: bool = True
    minigame_daily_coin_cap: int = Field(default=100, ge=0, le=10000)
    room_max_players: int = Field(8, ge=2, le=12)
    room_rounds: int = Field(5, ge=1, le=10)
    room_round_seconds: int = Field(15, ge=5, le=120)
    room_disconnect_seconds: int = Field(60, ge=20, le=600)
    room_idle_seconds: int = Field(7200, ge=60, le=86400)
    room_grace_ms: int = Field(150, ge=0, le=500)
    shiritori_enabled: bool = True
    shiritori_practice_ai_enabled: bool = False
    pet_gold_charm_enabled: bool = False
    pet_time_ticket_enabled: bool = False
    
    # Security
    secret_key: str = "your-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = Field(default=30, ge=2)
    refresh_token_expire_days: int = Field(default=14, ge=1)
    grammar_ai_timeout_seconds: int = Field(default=45, ge=1, le=90)
    grammar_analysis_ai_seconds: float = Field(default=4, ge=0.05, le=8)
    grammar_analysis_rules_seconds: float = Field(default=5, ge=0.05, le=5)
    grammar_analysis_cache_seconds: int = Field(default=300, ge=5, le=3600)
    grammar_ai_hourly_limit: int = Field(default=100, ge=1, le=500)
    
    daily_item_weights: dict[str, int] = {"grammar": 3, "kanji": 2, "vocab": 3, "flashcard": 1, "listening": 1}

    # LLM Configuration
    llm_provider: str = "ollama"  # "openai" or "ollama"
    openai_api_key: Optional[str] = None
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:3b"  # Qwen 2.5 3B - high-accuracy multilingual model optimized with 6-thread & token capping
    
    # ChromaDB
    chroma_persist_directory: str = "./chroma_db"
    
    # CORS
    allowed_origins: list = ["http://localhost:3000", "http://127.0.0.1:3000"]
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "0.0.0.0", "10.0.2.2"]
    
    # Rate Limiting
    rate_limit_per_minute: int = 60
    avatar_uploads_enabled: bool = False
    avatar_media_dir: Path = Path.home() / ".senpaiai" / "media" / "avatars"
    dictionary_ai_translation_enabled: bool = False
    dictionary_translation_per_minute: int = Field(5, ge=1, le=60)
    dictionary_translation_cooldown_seconds: int = Field(60, ge=1, le=86400)

    # Chat conversations and folders.
    chat_max_folders: int = 30
    chat_folder_name_max_length: int = 60
    chat_conversation_title_max_length: int = 80
    chat_history_group_gap_hours: int = 6
    chat_context_max_turns: int = 6
    chat_context_max_chars: int = 6000
    chat_messages_page_size: int = 30
    chat_messages_page_max_size: int = 100
    # Keep existing resource defaults; larger settings are opt-in after profiling.
    chat_ollama_context: int = 2048
    chat_output_tokens: int = 350

    # Application calendar and development-only reward tools
    app_timezone: str = "Asia/Ho_Chi_Minh"
    enable_dev_rewards: bool = False

    # In-process reminder scheduler and optional Web Push credentials.
    reminders_enabled: bool = True
    vapid_public_key: Optional[str] = None
    vapid_private_key: Optional[str] = None
    vapid_subject: str = "mailto:admin@senpaiai.local"

    whisper_model_size: str = "small"
    whisper_device: str = "cpu"
    whisper_model_dir: str = "/app/models"

    # Local backend development uses the host-published VOICEVOX port. Docker
    # Compose overrides this with its internal service URL.
    voicevox_url: str = "http://localhost:50021"
    listening_media_dir: str = str(Path(__file__).resolve().parents[2] / "media" / "audio")
    listening_voicevox_speaker_id: int = 1
    
    class Config:
        env_file = str(Path(__file__).resolve().parents[2] / ".env")
        extra = "ignore"

settings = Settings()
