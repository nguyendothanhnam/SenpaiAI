from pydantic_settings import BaseSettings
from pydantic import Field, SecretStr
from typing import Literal, Optional
from pathlib import Path
import os

class Settings(BaseSettings):
    admin_audit_retention_days: int | None = Field(None, ge=30, le=36500)
    # Database
    database_url: str = Field("postgresql://senpai:123456@localhost:5432/senpai_db", repr=False)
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
    secret_key: str = Field("your-secret-key-change-in-production", repr=False)
    app_environment: Literal["development", "test", "production"] = "development"
    payment_popular_package: str = "standard"
    seller_name: str = Field("", max_length=180)
    seller_tax_id: str = Field("", max_length=45)
    seller_address: str = Field("", max_length=400)
    seller_support_email: str = Field("", max_length=254)
    seller_tax_included: bool | None = None
    payment_policy_revision: str = Field("draft-1", pattern=r"^[A-Za-z0-9._-]{1,50}$")
    payment_policy_approved: bool = False
    financial_retention_days: int | None = Field(None, ge=1, le=36500)
    debug: bool = False
    payment_sandbox: bool = True
    payment_provider: Literal["mock", "vnpay", "momo"] = "mock"
    payment_mode: Literal["mock", "sandbox", "live"] | None = None
    payment_live_enabled: bool = False
    payment_limit_vnd: int = Field(200_000, ge=1000, le=50_000_000)
    payment_daily_limit_vnd: int = Field(500_000, ge=1000)
    payment_ipn_per_minute: int = Field(120, ge=1, le=5000)
    payment_stuck_minutes: int = Field(10, ge=1)
    payment_alert_rejected: int = Field(5, ge=1)
    payment_alert_stuck: int = Field(5, ge=1)
    payment_alert_discrepancies: int = Field(1, ge=1)
    payment_alert_error_percent: int = Field(20, ge=1, le=100)
    payment_global_daily_limit_vnd: int = Field(1_000_000, ge=1000)
    payment_live_trial: bool = True
    momo_sandbox_api: str = "https://test-payment.momo.vn"
    momo_live_api: str = "https://payment.momo.vn"
    momo_request_type: str = "captureWallet"

    @property
    def momo_partner_code(self):
        return os.environ.get("MOMO_PARTNER_CODE", "")

    momo_redirect_url: str = ""
    momo_ipn_url: str = ""
    momo_health_order_id: str = ""
    momo_ipn_ips: str = ""
    payment_ttl_minutes: int = Field(30, ge=1, le=1440)
    payment_orders_per_minute: int = Field(5, ge=1, le=100)
    gold_shop_min_price: int = Field(0, ge=0, le=2_147_483_647)
    gold_shop_max_price: int = Field(1_000_000, ge=0, le=2_147_483_647)
    subscription_grace_hours: int = Field(0, ge=0, le=168)
    vnpay_tmn_code: str = ""
    vnpay_return_url: str = ""
    vnpay_server_ip: str = ""
    auth_address_limit: int = Field(30, ge=1)
    auth_account_limit: int = Field(10, ge=1)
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
    llm_provider: Literal["ollama", "openai", "compatible"] = "ollama"
    ai_admin_emails: str = ""  # Comma-separated; read only by the explicit promotion CLI.
    ai_quota_mode: Literal["off", "observe", "enforce"] = "observe"
    ai_package_ollama_models: str = ""  # Extra configured model names, comma-separated.
    ai_package_openai_models: str = ""  # Extra configured model names, comma-separated.
    openai_model: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    compatible_ai_base_url: str = ""
    compatible_ai_model: str = ""
    compatible_ai_models: str = ""
    ai_external_features: list[str] = Field(default_factory=list)
    ai_external_completion_token_models: list[str] = Field(default_factory=list)
    ai_external_context_tokens: int = Field(16000, ge=256, le=200000)
    ai_fallback_models: dict[str, list[str]] = Field(default_factory=dict)
    ai_provider_timeout_seconds: float = Field(15, ge=0.1, le=90)
    ai_provider_retries: int = Field(2, ge=0, le=3)
    ai_circuit_failures: int = Field(3, ge=1)
    ai_circuit_seconds: int = Field(30, ge=1)
    ai_prices_file: Path = Path(__file__).resolve().parents[1] / "data" / "ai_prices.json"
    ai_monthly_budget_microusd: int | None = Field(None, ge=0)
    ai_budget_alert_percent: list[int] = Field(default_factory=lambda: [50, 80, 100])
    ai_abuse_tokens_per_hour: int = Field(50000, ge=1)
    ai_new_user_quota_tokens: int | None = Field(5000, ge=1)
    ai_new_user_days: int = Field(2, ge=1)
    ai_input_bytes: dict[str, int] = Field(default_factory=lambda: {
        "default": 65536, "chat": 32000, "analysis_grammar": 16000, "analysis_translate": 16000,
        "analysis_jlpt_level": 16000, "dictionary": 4096, "shiritori": 4096,
        "voice": 65536, "listening": 100000, "grammar_practice": 32000, "internship": 65536,
    })
    ai_http_body_bytes: dict[str, int] = Field(default_factory=lambda: {
        "chat": 65536, "analysis_grammar": 65536, "analysis_translate": 65536, "analysis_jlpt_level": 65536,
        "grammar_practice": 65536, "voice": 65536, "dictionary": 16384, "shiritori": 16384,
        "listening": 262144, "internship": 262144, "auth": 16384,
    })
    ai_public_cache_seconds: int = Field(300, ge=0, le=3600)
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:3b"  # Qwen 2.5 3B - high-accuracy multilingual model optimized with 6-thread & token capping
    ollama_embedding_model: str = "nomic-embed-text"

    @property
    def payment_mock_secret(self) -> SecretStr:
        return SecretStr(os.environ.get("PAYMENT_MOCK_SECRET", ""))

    @property
    def vnpay_hash_secret(self) -> SecretStr:
        return SecretStr(os.environ.get("VNPAY_HASH_SECRET", ""))

    @property
    def openai_api_key(self) -> SecretStr | None:
        value = os.environ.get("OPENAI_API_KEY")
        return SecretStr(value) if value else None

    @property
    def compatible_ai_api_key(self) -> SecretStr | None:
        value = os.environ.get("COMPATIBLE_AI_API_KEY")
        return SecretStr(value) if value else None
    
    # ChromaDB
    chroma_persist_directory: str = "./chroma_db"
    
    # CORS
    allowed_origins: list = ["http://localhost:3000", "http://127.0.0.1:3000"]
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "0.0.0.0", "10.0.2.2"]
    
    # Rate Limiting
    rate_limit_per_minute: int = 60
    avatar_uploads_enabled: bool = False
    avatar_media_dir: Path = Path.home() / ".senpaiai" / "media" / "avatars"
    shop_media_dir: Path = Path.home() / ".senpaiai" / "media" / "gold-shop"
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
