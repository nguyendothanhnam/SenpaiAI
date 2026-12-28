"""Validated administration payloads for versioned AI policy."""

import re
from typing import Annotated, Literal, get_args

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StringConstraints, field_validator, model_validator

from ..core.config import settings

Feature = Literal["analysis_grammar", "analysis_translate", "analysis_jlpt_level", "chat", "dictionary",
                  "grammar_practice", "internship", "library", "listening", "shiritori", "voice", "speech_transcription"]
FEATURES = get_args(Feature)
LimitKind = Literal["max_input_tokens", "max_output_tokens", "max_tokens_per_request", "max_context_length", "daily_tokens", "monthly_tokens", "requests_per_minute"]
LIMIT_KINDS = get_args(LimitKind)
PositiveLimit = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
AccountId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
Code = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,31}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModelChoice(Payload):
    provider: Literal["ollama", "openai", "compatible", "whisper"]
    model: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_./:-]{1,128}$")]


def available_models():
    configured = {
        "ollama": {settings.ollama_model, settings.ollama_embedding_model, *settings.ai_package_ollama_models.split(",")},
        "openai": {settings.openai_model, *settings.ai_package_openai_models.split(",")},
        "compatible": {settings.compatible_ai_model, *settings.compatible_ai_models.split(",")},
        "whisper": {settings.whisper_model_size},
    }
    return {provider: sorted({value.strip() for value in names if value.strip()})
            for provider, names in configured.items()}


class Configuration(Payload):
    models_by_feature: dict[Feature, ModelChoice] = Field(default_factory=dict)
    models_by_task: dict[Feature, dict[Literal["simple", "complex"], ModelChoice]] = Field(default_factory=dict)
    max_input_tokens: PositiveLimit | None = None
    max_output_tokens: PositiveLimit | None = None
    max_tokens_per_request: PositiveLimit | None = None
    max_context_length: PositiveLimit | None = None
    daily_tokens: PositiveLimit | None = None
    monthly_tokens: PositiveLimit | None = None
    requests_per_minute: PositiveLimit | None = None
    allowed_features: list[Feature] = Field(default_factory=lambda: list(FEATURES), max_length=len(FEATURES))
    on_quota_exhausted: Literal["reject", "fallback"] = "fallback"
    on_request_too_large: Literal["reject", "truncate"] = "reject"

    @field_validator("allowed_features")
    @classmethod
    def unique_features(cls, values):
        if len(values) != len(set(values)):
            raise ValueError("duplicate_ai_feature")
        return values

    def validate_models(self, only_feature=None):
        configured = available_models()
        choices = [*self.models_by_feature.items(), *((feature, choice)
                   for feature, tasks in self.models_by_task.items() for choice in tasks.values())]
        for feature, choice in choices:
            if only_feature is not None and feature != only_feature:
                continue
            if choice.model not in configured[choice.provider]:
                raise ValueError("unknown_ai_model")
            if (feature == "speech_transcription") != (choice.provider == "whisper"):
                raise ValueError("invalid_ai_provider_for_feature")
            if feature in {"dictionary", "library", "internship"} and choice.provider != "ollama":
                raise ValueError("invalid_ai_provider_for_feature")


class Confirmed(Payload):
    confirm: StrictBool

    @field_validator("confirm")
    @classmethod
    def must_confirm(cls, value):
        if not value:
            raise ValueError("explicit_confirmation_required")
        return value


class NewPackage(Payload):
    code: Code
    name: Name
    description: Description = ""


class PackageChange(Confirmed):
    reason: Reason | None = None
    name: Name | None = None
    description: Description | None = None
    enabled: StrictBool | None = None


class Retirement(Confirmed):
    reason: Reason | None = None


class Offer(Confirmed):
    reason: Reason
    request_key: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{8,64}$")]
    price_vnd: Annotated[int, Field(strict=True, ge=0, le=9_999_999_999)]
    term_count: Annotated[int, Field(strict=True, ge=1, le=3650)]
    term_unit: Literal["day", "month"]
    display_name: Name
    benefits: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    tier: Annotated[int, Field(strict=True, ge=0, le=1000)]

    @model_validator(mode="after")
    def check_term(self):
        if self.term_unit == "month" and self.term_count > 120:
            raise ValueError("invalid_term")
        return self


class Draft(Payload):
    offer: Offer | None = None
    configuration: Configuration | None = None
    notes: Description | None = None
    copy_from: PositiveLimit | None = None


class DraftChange(Payload):
    configuration: Configuration | None = None
    notes: Description | None = None


class Activation(Confirmed):
    effective_at: AwareDatetime | None = None
    reason: Reason | None = None


class Assignment(Confirmed):
    user_ids: Annotated[list[AccountId], Field(min_length=1, max_length=200)]
    package_code: Code
    pinned_version: PositiveLimit | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    reason: Reason

    @model_validator(mode="after")
    def valid_assignment(self):
        if len(self.user_ids) != len(set(self.user_ids)):
            raise ValueError("duplicate_user_id")
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("invalid_assignment_window")
        return self


class OverrideChange(Confirmed):
    value: PositiveLimit
    expires_at: AwareDatetime | None = None
    reason: Reason


class RemoveOverride(Confirmed):
    reason: Reason


class LockChange(Confirmed):
    locked: StrictBool
    reason: Reason
