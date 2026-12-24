"""Model transport adapters. Remote responses and credentials stay at this boundary."""

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from threading import Lock
from time import monotonic, sleep
from typing import Callable, Protocol
from urllib.parse import urlsplit

import httpx

from ..core.config import settings

EXTERNAL = {"openai", "compatible"}
LOCAL_ONLY = {"dictionary", "internship", "library", "speech_transcription"}
TRANSIENT = {429, 500, 502, 503, 504}
EMAIL = re.compile(r"[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)+", re.I)
IDENTIFIER = re.compile(r"(?i)\b(user[_ -]?id|account[_ -]?id|username|phone|email)\s*[:=]\s*[^\s,;]+")
PHONE = re.compile(r"(?<!\w)(?:\+?\d[ ()-]*){9,15}(?!\w)")
TOKEN = re.compile(r"\b(?:sk-(?:proj-)?|gsk_)[A-Za-z0-9_-]{12,}\b")


def scrub(text, identities=()):
    result = TOKEN.sub("[redacted]", PHONE.sub("[redacted]", IDENTIFIER.sub("[redacted]", EMAIL.sub("[redacted]", text))))
    for identity in identities:
        if identity:
            result = re.sub(r"(?<!\w)" + re.escape(identity) + r"(?!\w)", "[redacted]", result, flags=re.I)
    return result


@dataclass(frozen=True)
class CompletionTarget:
    provider: str
    model_name: str
    temperature: float = 0
    max_tokens: int = 1000


class Adapter(Protocol):
    def send(self, payload: dict, timeout: float) -> dict: ...


@dataclass
class OllamaAdapter:
    transport: Callable[[dict], dict]

    def send(self, payload, timeout):
        result = self.transport(payload)
        return result if isinstance(result, dict) else result.model_dump()

    @staticmethod
    async def send_async(client, url, payload):
        response = await client.post(url, json=payload)
        response.raise_for_status()
        return response.json()


class ProviderFailure(Exception):
    def __init__(self, *, status=None, retry_after=0.0, timeout=False, ambiguous=False):
        super().__init__("ai_provider_failed")
        self.status_code = status
        self.retry_after = retry_after
        self.timeout = timeout
        self.ambiguous = ambiguous

    @property
    def transient(self):
        return self.status_code in TRANSIENT


def retry_after(value):
    try:
        return max(0.0, float(value))
    except (ValueError, TypeError):
        try:
            return max(0.0, (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds())
        except (ValueError, TypeError, OverflowError):
            return 0.0


@dataclass
class CompatibleAdapter:
    provider: str
    identities: tuple = ()

    def send(self, payload, timeout):
        is_openai = self.provider == "openai"
        base = settings.openai_base_url if is_openai else settings.compatible_ai_base_url
        secret = settings.openai_api_key if is_openai else settings.compatible_ai_api_key
        endpoint = urlsplit(base)
        if endpoint.scheme != "https" or not endpoint.hostname or endpoint.username or endpoint.password or (
                endpoint.query or endpoint.fragment or not secret):
            raise ProviderFailure()
        options = payload.get("options") or {}
        messages = payload.get("messages")
        if messages is None:
            messages = [{"role": "user", "content": payload.get("prompt", "")}]
        credentials = (settings.openai_api_key, settings.compatible_ai_api_key)
        identities = (*self.identities, *(key.get_secret_value() for key in credentials if key))
        body = {"model": payload["model"], "stream": False, "max_tokens": options["num_predict"],
                "messages": [{"role": row["role"], "content": scrub(row["content"], identities)} for row in messages]}
        if f"{self.provider}:{payload['model']}" in settings.ai_external_completion_token_models:
            body["max_completion_tokens"] = body.pop("max_tokens")
        elif "temperature" in options:
            body["temperature"] = options["temperature"]
        if payload.get("format"):
            body["response_format"] = {"type": "json_object"}
        try:
            deadline = monotonic() + timeout
            with httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False) as client:
                with client.stream("POST", base.rstrip("/") + "/chat/completions", json=body,
                                   headers={"Authorization": "Bearer " + secret.get_secret_value()}) as response:
                    if response.status_code != 200:
                        raise ProviderFailure(status=response.status_code, retry_after=retry_after(response.headers.get("Retry-After")),
                                              ambiguous=response.status_code >= 500)
                    data = bytearray()
                    for piece in response.iter_bytes():
                        data.extend(piece)
                        if len(data) > 1_000_000 or monotonic() >= deadline:
                            raise ProviderFailure(timeout=monotonic() >= deadline, ambiguous=True)
            result = json.loads(data)
            choice = result["choices"][0]
            text = choice["message"]["content"]
            if not isinstance(text, str):
                raise ValueError
            text = scrub(text, identities)
            usage = result.get("usage") or {}
            return {"model": payload["model"], "message": {"content": text}, "response": text,
                    "prompt_eval_count": usage.get("prompt_tokens"), "eval_count": usage.get("completion_tokens"),
                    "done": True, "done_reason": choice.get("finish_reason")}
        except httpx.TimeoutException:
            raise ProviderFailure(timeout=True, ambiguous=True) from None
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError):
            raise ProviderFailure(ambiguous=True) from None


class Circuit:
    def __init__(self):
        self.states = {}
        self.lock = Lock()

    def allow(self, provider):
        with self.lock:
            failures, reopen = self.states.get(provider, (0, 0))
            if reopen and monotonic() < reopen:
                return False
            if reopen:
                self.states[provider] = failures, monotonic() + settings.ai_circuit_seconds
            return True

    def success(self, provider):
        with self.lock:
            self.states.pop(provider, None)

    def failure(self, provider):
        with self.lock:
            failures, _ = self.states.get(provider, (0, 0))
            failures += 1
            self.states[provider] = (failures, monotonic() + settings.ai_circuit_seconds
                                     if failures >= settings.ai_circuit_failures else 0)


def wait_retry(error, attempt, remaining):
    backoff = max(error.retry_after, min(4, 0.25 * 2 ** attempt))
    if backoff >= remaining:
        return False
    sleep(backoff)
    return True
