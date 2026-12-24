"""Shared instrumentation at the model boundary. Only scalar metadata leaves this module."""

import asyncio
import logging
import re
import time
from collections import OrderedDict
from contextlib import asynccontextmanager, contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from threading import Lock
from types import SimpleNamespace
from typing import Callable

import httpx
from sqlalchemy.exc import SQLAlchemyError

from ..core.config import settings
from .ai_provider import (EXTERNAL, LOCAL_ONLY, Circuit, CompatibleAdapter, CompletionTarget, OllamaAdapter,
                          ProviderFailure, wait_retry)

logger = logging.getLogger(__name__)


@dataclass
class Actor:
    user_id: int | None = None
    created_at: datetime | None = None
    system_only: bool = False
    fallback_code: str | None = None
    external: bool = False
    identities: tuple = ()
    usage_changed: bool = False


_actor: ContextVar[Actor | None] = ContextVar("ai_actor", default=None)
_feature: ContextVar[str] = ContextVar("ai_feature", default="system")
_local_only: ContextVar[bool] = ContextVar("ai_local_only", default=False)
_public_cache: ContextVar[bool] = ContextVar("ai_public_cache", default=False)


@contextmanager
def ai_scope(feature: str, *, new_request: bool = False, system: bool = False):
    feature_token = _feature.set(feature)
    actor_token = _actor.set(Actor(system_only=system)) if new_request or system else None
    try:
        yield
    finally:
        _feature.reset(feature_token)
        if actor_token is not None:
            _actor.reset(actor_token)


def identify_user(user):
    actor = _actor.get()
    if actor is not None and not actor.system_only:
        actor.user_id, actor.created_at = user.id, user.created_at
        actor.identities = (getattr(user, "email", None), getattr(user, "username", None))


@contextmanager
def local_only(enabled=True, *, public_cache=False):
    token = _local_only.set(enabled or _local_only.get())
    cache_token = _public_cache.set(public_cache and not enabled)
    try:
        yield
    finally:
        _local_only.reset(token)
        _public_cache.reset(cache_token)


def use_fallback(error, *, always=False):
    if not (always or error.fallback):
        raise error
    actor = _actor.get()
    if actor is not None:
        actor.fallback_code = error.detail["code"]
    return error.detail["code"]


def route_feature(path: str):
    path = path.removeprefix("/api/")
    prefix, _, rest = path.strip("/").partition("/")
    if prefix == "analysis" and rest in {"grammar", "translate", "jlpt-level"}:
        return "analysis_" + rest.replace("-", "_")
    return prefix.replace("-", "_") or "system"


class AiRequestContext:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            from starlette.responses import JSONResponse
            from .ai_quota import AiPolicyError
            feature = route_feature(scope["path"])
            headers = dict(scope.get("headers", ()))
            json_body = b"application/json" in headers.get(b"content-type", b"").lower()
            limit = settings.ai_http_body_bytes.get(feature) if json_body and scope["method"] in {"POST", "PUT", "PATCH"} else None
            length = headers.get(b"content-length", b"")
            if limit is not None and length.isdigit() and len(length) < 20 and int(length) > limit:
                error = AiPolicyError("ai_request_too_large", 413, kind="input_bytes", limit=limit, used=int(length))
                await JSONResponse({"detail": error.detail}, status_code=413)(scope, receive, send)
                return
            consumed = 0

            async def limited_receive():
                nonlocal consumed
                message = await receive()
                consumed += len(message.get("body", b""))
                if consumed > limit:
                    raise AiPolicyError("ai_request_too_large", 413, kind="input_bytes", limit=limit, used=consumed)
                return message

            async def marked(message):
                actor = _actor.get()
                if message["type"] == "http.response.start" and actor:
                    headers = list(message.get("headers", ()))
                    if actor.fallback_code:
                        headers.append((b"x-ai-fallback", actor.fallback_code.encode("ascii")))
                    if actor.external:
                        headers.append((b"x-ai-external", b"1"))
                    if actor.user_id is not None and actor.usage_changed:
                        headers.append((b"x-ai-usage-changed", b"1"))
                    message = {**message, "headers": headers}
                await send(message)

            with ai_scope(feature, new_request=True):
                await self.app(scope, limited_receive if limit is not None else receive, marked)
        else:
            await self.app(scope, receive, send)


def _char_count(value):
    if isinstance(value, str):
        return len(value)
    if isinstance(value, (list, tuple)):
        return sum(_char_count(item) for item in value)
    if isinstance(value, dict):
        return _char_count(value.get("content", value.get("text", "")))
    return _char_count(value.content) if hasattr(value, "content") else 0


def _valid_tokens(value):
    return type(value) is int and 0 <= value <= 2_147_483_647


def _error_type(error):
    if isinstance(error, ProviderFailure) and error.timeout:
        return "timeout"
    reason = getattr(error, "reason", None)
    response = getattr(error, "response", None)
    code = getattr(error, "status_code", None) or getattr(response, "status_code", None)
    if (isinstance(error, (TimeoutError, httpx.TimeoutException, asyncio.CancelledError))
            or isinstance(reason, TimeoutError) or "timeout" in type(error).__name__.lower() or code in (408, 504)):
        return "timeout"
    if isinstance(error, httpx.HTTPStatusError) or code:
        return "http_error"
    if isinstance(error, (ConnectionError, httpx.TransportError)):
        return "connection"
    if isinstance(error, (ValueError, KeyError, TypeError)):
        return "invalid_response"
    return "provider_error"


@dataclass
class Result:
    input_tokens: int | None = None
    output_tokens: int | None = None
    output_chars: int = 0
    resolved_model: str | None = None
    error_type: str | None = None
    estimated_cost_microusd: int | None = None
    cache_hit: bool = False

    def ollama(self, payload, *, embedding=False):
        if not hasattr(payload, "get"):
            payload = payload.model_dump()
        self.input_tokens = payload.get("prompt_eval_count")
        self.output_tokens = 0 if embedding else payload.get("eval_count")
        self.resolved_model = payload.get("model")
        if not embedding:
            message = payload.get("message") or {}
            self.output_chars = _char_count(message) or _char_count(payload.get("response", ""))
            if payload.get("done") is False or payload.get("done_reason") == "length":
                self.error_type = "incomplete_output"

    def openai(self, response):
        metadata = getattr(response, "llm_output", None) or {}
        usage = metadata.get("token_usage") or metadata.get("usage") or {}
        self.input_tokens = usage.get("prompt_tokens")
        self.output_tokens = usage.get("completion_tokens")
        self.resolved_model = metadata.get("model_name")
        generations = [item for group in response.generations for item in group]
        self.output_chars = sum(_char_count(item.text) for item in generations)
        if len(generations) == 1 and hasattr(generations[0], "message"):
            usage = getattr(generations[0].message, "usage_metadata", None) or {}
            if not _valid_tokens(self.input_tokens):
                self.input_tokens = usage.get("input_tokens")
            if not _valid_tokens(self.output_tokens):
                self.output_tokens = usage.get("output_tokens")


class AiGateway:
    sink: Callable | None = None
    quota_factory: Callable | None = None

    def __init__(self):
        self.circuit = Circuit()
        self.cache = OrderedDict()
        self.cache_lock = Lock()

    def tracks_user(self):
        actor = _actor.get()
        return self.quota_factory is not None and actor is not None and actor.user_id is not None and not actor.system_only

    def enforcing_user(self):
        from .ai_operations import quota_mode
        if not self.tracks_user():
            return False
        try:
            with self.quota_factory() as db:
                return quota_mode(db) == "enforce"
        except SQLAlchemyError:
            return settings.ai_quota_mode == "enforce"

    def has_fallback(self):
        return bool(settings.ai_fallback_models.get(_feature.get()))

    def prepare(self, provider, model, inputs, output, *, feature=None, context=None, embedding=False, input_bound=None):
        from .ai_quota import Admission, AiPolicyError, ModelCall, admit
        from .ai_operations import before_call
        call = ModelCall(provider, model, inputs, output, context, embedding, input_bound)
        actor = _actor.get()
        factory = self.quota_factory
        feature = feature or _feature.get()
        size = sum(len(str(row.get("content", "")).encode("utf-8")) for row in inputs) if isinstance(inputs, list) else len(inputs.encode("utf-8"))
        cap = settings.ai_input_bytes.get(feature, settings.ai_input_bytes.get("default", 65536))
        if size > cap:
            raise AiPolicyError("ai_request_too_large", 422, kind="input_bytes", limit=cap, used=size, fallback=True)
        before_call(factory, feature)
        if actor is None or actor.system_only or actor.user_id is None or factory is None:
            return Admission(call)
        try:
            admission = admit(factory, actor, feature, call)
            actor.usage_changed = admission.entry_id is not None or actor.usage_changed
            return admission
        except SQLAlchemyError:
            logger.warning("ai_quota_admission_failed")
            if settings.ai_quota_mode == "enforce" or settings.app_environment == "production":
                raise AiPolicyError("ai_policy_unavailable", 503, fallback=True) from None
            return Admission(call)

    @contextmanager
    def observe(self, provider, model, inputs, *, feature=None, admission=None):
        actor = _actor.get()
        user_id, owner_created_at = (actor.user_id, actor.created_at) if actor else (None, None)
        started_at, started = datetime.now(timezone.utc), time.perf_counter()
        result = Result()
        completed = False
        try:
            yield result
            completed = True
        except BaseException as error:
            result.error_type = _error_type(error)
            raise
        finally:
            if admission is not None and admission.entry_id is not None:
                from .ai_quota import settle
                try:
                    settle(self.quota_factory, admission, result, succeeded=completed)
                except Exception:
                    logger.warning("ai_quota_settlement_failed")
            try:
                self.record(result, provider, model, inputs, feature, user_id, owner_created_at, started_at, started)
            except Exception:
                logger.warning("ai_usage_emit_failed")

    def record(self, result, provider, model, inputs, feature, user_id, owner_created_at, started_at, started):
        if self.sink is None:
            return
        measured_input = _valid_tokens(result.input_tokens)
        measured_output = _valid_tokens(result.output_tokens)
        model_name = result.resolved_model
        if not isinstance(model_name, str) or not re.fullmatch(r"[A-Za-z0-9_./:-]{1,128}", model_name):
            model_name = model
        self.sink(dict(
            user_id=user_id, owner_created_at=owner_created_at, started_at=started_at, provider=provider,
            model=str(model_name)[:128], feature=(feature or _feature.get())[:64],
            input_tokens=result.input_tokens if measured_input else (_char_count(inputs) + 3) // 4,
            output_tokens=result.output_tokens if measured_output else (result.output_chars + 3) // 4,
            estimated=not (measured_input and measured_output),
            duration_ms=min(2_147_483_647, round((time.perf_counter() - started) * 1000)),
            outcome="timeout" if result.error_type == "timeout" else "error" if result.error_type else "success",
            error_type=result.error_type,
            estimated_cost_microusd=result.estimated_cost_microusd, cache_hit=result.cache_hit,
        ))

    @asynccontextmanager
    async def observe_async(self, admission):
        from .ai_quota import settle
        call = admission.call
        completed = False
        with self.observe(call.provider, call.model, call.inputs) as usage:
            try:
                yield usage
                completed = True
            finally:
                if admission.entry_id is not None:
                    try:
                        await asyncio.shield(asyncio.to_thread(settle, self.quota_factory, admission, usage,
                                                               succeeded=completed))
                    except Exception:
                        logger.warning("ai_quota_settlement_failed")

    @staticmethod
    def metadata(method, *args, **kwargs):
        try:
            method(*args, **kwargs)
        except Exception:
            logger.warning("ai_provider_usage_unavailable")

    def ollama_prepare(self, payload, *, embedding=False, feature=None):
        options = payload.get("options") or {}
        return self.prepare("ollama", payload["model"], payload.get("messages", payload.get("prompt", "")),
                            0 if embedding else options.get("num_predict", 350),
                            feature=feature, context=options.get("num_ctx"), embedding=embedding)

    def ollama_payload(self, payload, call):
        key = "messages" if isinstance(call.inputs, list) else "prompt"
        options = payload.get("options") or {}
        updated = {**payload, "model": call.model, key: call.inputs}
        enforced_default = call.enforce_output and "num_predict" not in options
        if not call.embedding and (enforced_default or options.get("num_predict", 350) != call.output
                                   or options.get("num_ctx") != call.context):
            updated["options"] = {**options, "num_predict": call.output}
            if call.context is not None:
                updated["options"]["num_ctx"] = call.context
        return updated

    def _finish(self, admission, usage, *, succeeded):
        from .ai_quota import settle
        if admission.entry_id is not None:
            try:
                settle(self.quota_factory, admission, usage, succeeded=succeeded)
            except SQLAlchemyError:
                logger.warning("ai_quota_settlement_failed")

    def _paid_attempt(self, adapter, payload, call, feature, timeout, outcome):
        from .ai_operations import before_call, cost, get_rate, reconcile
        from .ai_quota import AiPolicyError, input_upper
        rate = get_rate(call.provider, call.model)
        if rate is None:
            raise AiPolicyError("ai_price_unavailable", 503, fallback=True)
        estimate = cost(rate, input_upper(call), call.output)
        month = before_call(self.quota_factory, feature, reserved=estimate)
        actor = _actor.get()
        if actor:
            actor.external = True
        with self.observe(call.provider, call.model, call.inputs, feature=feature) as usage:
            charged = estimate
            try:
                result = adapter.send(payload, timeout)
                usage.ollama(result)
                usage.resolved_model = call.model
                raw_in = usage.input_tokens if _valid_tokens(usage.input_tokens) else input_upper(call)
                raw_out = usage.output_tokens if _valid_tokens(usage.output_tokens) else call.output
                charged = cost(rate, raw_in, raw_out)
                outcome.input_tokens, outcome.output_tokens = usage.input_tokens, usage.output_tokens
                return result
            except ProviderFailure as error:
                if not error.ambiguous:
                    charged = 0
                    usage.input_tokens = usage.output_tokens = 0
                outcome.input_tokens, outcome.output_tokens = usage.input_tokens, usage.output_tokens
                raise
            finally:
                usage.estimated_cost_microusd = charged
                try:
                    reconcile(self.quota_factory, month, estimate, charged)
                except SQLAlchemyError:
                    logger.warning("ai_spend_reconciliation_failed")

    def _candidates(self, call, feature):
        from ..models.ai_package import Configuration, ModelChoice
        if call.embedding or feature in LOCAL_ONLY:
            return [call]
        choices = [call]
        for entry in settings.ai_fallback_models.get(feature, ())[:3]:
            provider, _, model = entry.partition(":")
            try:
                choice = ModelChoice(provider=provider, model=model)
                Configuration(models_by_feature={feature: choice}).validate_models()
            except ValueError:
                continue
            revised = replace(call, provider=provider, model=model)
            if revised not in choices and provider != "whisper":
                choices.append(revised)
        return choices

    def _dispatch(self, admission, payload, feature, native=None, *, replay_safe=True):
        from .ai_operations import before_call
        from .ai_quota import Admission, AiPolicyError, admit, fit
        current = admission.call
        candidates = self._candidates(current, feature) if replay_safe else [current]
        deadline = time.monotonic() + settings.ai_provider_timeout_seconds
        actor = _actor.get()
        if (feature in LOCAL_ONLY or _local_only.get()) and current.provider in EXTERNAL:
            candidates = [replace(current, provider="ollama", model=settings.ollama_model)]
        last_policy = None
        pending = admission
        outcome = Result(input_tokens=0, output_tokens=0)
        succeeded = False
        cache_key = None
        if replay_safe and _public_cache.get() and feature == "listening" and settings.ai_public_cache_seconds:
            import json
            from hashlib import sha256
            cache_key = sha256(json.dumps([current.provider, self.ollama_payload(payload, current)],
                                          sort_keys=True, ensure_ascii=False).encode()).digest()
            with self.cache_lock:
                cached = self.cache.get(cache_key)
            if cached and cached[0] > time.monotonic():
                with self.observe(current.provider, current.model, "", feature=feature, admission=admission) as usage:
                    usage.input_tokens = usage.output_tokens = 0
                    usage.cache_hit = True
                return cached[1]
        def next_attempt(call):
            if self.tracks_user():
                try:
                    return admit(self.quota_factory, actor, feature, call, select_model=False)
                except SQLAlchemyError:
                    raise AiPolicyError("ai_policy_unavailable", 503, fallback=True) from None
            return Admission(call)

        try:
            for call in candidates:
                amended = self.ollama_payload(payload, call)
                if call.provider == "ollama":
                    before_call(self.quota_factory, feature)
                    if pending is None:
                        pending = next_attempt(call)
                        call = pending.call
                        amended = self.ollama_payload(payload, call)
                    with self.observe(call.provider, call.model, call.inputs, feature=feature) as usage:
                        try:
                            adapter = native if native is not None else OllamaAdapter(self._local_chat)
                            result = adapter.send(amended, settings.ai_provider_timeout_seconds)
                            self.metadata(usage.ollama, result, embedding=call.embedding)
                            outcome.input_tokens, outcome.output_tokens = usage.input_tokens, usage.output_tokens
                            succeeded = True
                            if cache_key and call == current:
                                self.store_listening_cache(cache_key, result)
                            return result
                        except Exception as error:
                            self._finish(pending, Result(), succeeded=False)
                            pending = None
                            transport_error = isinstance(error, (httpx.HTTPError, ConnectionError, TimeoutError))
                            sdk_error = type(error).__module__.startswith("ollama") and hasattr(error, "status_code")
                            if len(candidates) == 1 or not (transport_error or sdk_error):
                                raise
                            continue
                if call.provider not in EXTERNAL or feature not in settings.ai_external_features or _local_only.get():
                    last_policy = AiPolicyError("ai_external_unavailable", 503, fallback=True)
                    continue
                context_limit = settings.ai_external_context_tokens
                output = min(call.output, context_limit // 2)
                bounded = fit(replace(call, output=1), context_limit - output + 1, True)
                if bounded is None:
                    last_policy = AiPolicyError("ai_request_too_large", 422, fallback=True)
                    continue
                call = replace(bounded, output=output)
                amended = self.ollama_payload(payload, call)
                adapter = CompatibleAdapter(call.provider, actor.identities if actor else ())
                amended["options"] = {**(amended.get("options") or {}), "num_predict": call.output}
                attempts = 1 + (settings.ai_provider_retries if replay_safe else 0)
                for attempt in range(attempts):
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not self.circuit.allow(call.provider):
                        break
                    if pending is None:
                        pending = next_attempt(call)
                        call = pending.call
                        amended = self.ollama_payload(amended, call)
                        amended["options"] = {**(amended.get("options") or {}), "num_predict": call.output}
                    try:
                        result = self._paid_attempt(adapter, amended, call, feature, remaining, outcome)
                        self.circuit.success(call.provider)
                        succeeded = True
                        if cache_key and (call.provider, call.model) == (current.provider, current.model):
                            self.store_listening_cache(cache_key, result)
                        return result
                    except AiPolicyError as error:
                        if error.detail["code"] != "ai_price_unavailable":
                            raise
                        last_policy = error
                        break
                    except ProviderFailure as error:
                        self._finish(pending, outcome, succeeded=False)
                        pending = None
                        outcome = Result(input_tokens=0, output_tokens=0)
                        if error.transient or error.ambiguous:
                            self.circuit.failure(call.provider)
                        if error.timeout or (error.ambiguous and not error.transient):
                            raise AiPolicyError("ai_service_unavailable", 503, fallback=True) from None
                        if not error.transient or attempt == attempts - 1 or not wait_retry(
                                error, attempt, deadline - time.monotonic()):
                            break
            if last_policy:
                raise last_policy
            raise AiPolicyError("ai_service_unavailable", 503, fallback=True)
        finally:
            if pending is not None:
                self._finish(pending, outcome, succeeded=succeeded)

    def store_listening_cache(self, key, result):
        import json
        from .ai_provider import scrub
        try:
            content = result.get("message", {}).get("content") or result["response"]
            if len(content) > 10000 or result.get("done_reason") == "length" or scrub(content) != content:
                return
            # Cache only the intended public draft fields, never provider metadata.
            draft = json.loads(content)
            segments = draft.get("segments") if isinstance(draft, dict) else None
            if not isinstance(segments, list) or not 4 <= len(segments) <= 10:
                return
            if not all(isinstance(row, dict) and all(isinstance(row.get(key), str) for key in ("ja", "vi"))
                       for row in segments):
                return
            safe = json.dumps({
                "title": draft.get("title"), "description": draft.get("description", ""),
                "segments": [{"ja": row["ja"], "vi": row["vi"]} for row in segments],
            }, ensure_ascii=False)
            with self.cache_lock:
                self.cache[key] = (time.monotonic() + settings.ai_public_cache_seconds,
                    {"message": {"content": safe}, "response": safe, "done": True, "done_reason": "stop"})
                self.cache.move_to_end(key)
                if len(self.cache) > 256:
                    self.cache.popitem(last=False)
        except (KeyError, TypeError, ValueError):
            return

    @staticmethod
    def _local_chat(payload):
        with httpx.Client(timeout=settings.ai_provider_timeout_seconds) as client:
            response = client.post(settings.ollama_base_url.rstrip("/") + "/api/chat", json={**payload, "stream": False})
            response.raise_for_status()
            return response.json()

    def ollama_sync(self, payload, perform, *, embedding=False, feature=None, public_cache=False):
        feature = feature or _feature.get()
        if public_cache and feature == "dictionary" and settings.ai_public_cache_seconds:
            from .ai_operations import before_call
            from hashlib import sha256
            import json
            before_call(self.quota_factory, feature)
            key = sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).digest()
            with self.cache_lock:
                cached = self.cache.get(key)
                if cached and cached[0] > time.monotonic():
                    with self.observe("ollama", payload["model"], "", feature=feature) as usage:
                        usage.cache_hit = True
                        usage.input_tokens = usage.output_tokens = 0
                    return cached[1]
        else:
            key = None
        admission = self.ollama_prepare(payload, embedding=embedding, feature=feature)
        result = self._dispatch(admission, payload, feature, OllamaAdapter(perform))
        # Only public lexicon entries opt in. Cache a bounded, parsed dictionary value after validation.
        if key is not None and admission.call.model == payload["model"] and result.get("done_reason") != "length":
            import json
            try:
                meaning = json.loads(result["message"]["content"])["meaning_vi"]
                if isinstance(meaning, str) and re.fullmatch(r"[\w ,;()./–-]{1,120}", meaning) and not re.search(r"\d", meaning):
                    with self.cache_lock:
                        safe = {"message": {"content": json.dumps({"meaning_vi": meaning})}, "done": True, "done_reason": "stop"}
                        self.cache[key] = (time.monotonic() + settings.ai_public_cache_seconds, safe)
                        self.cache.move_to_end(key)
                        if len(self.cache) > 256:
                            self.cache.popitem(last=False)
            except (KeyError, TypeError, ValueError):
                pass
        return result

    def ollama_sdk(self, method, **payload):
        return self.ollama_sync(payload, lambda data: method(**data))

    def ollama_http(self, client, url, payload, *, embedding=False, feature=None, public_cache=False):
        def send(data):
            response = client.post(url, json=data)
            response.raise_for_status()
            return response.json()

        return self.ollama_sync(payload, send, embedding=embedding, feature=feature, public_cache=public_cache)

    async def ollama_http_async(self, client, url, payload):
        admission = await asyncio.to_thread(self.ollama_prepare, payload)
        call = admission.call
        feature = _feature.get()
        if call.provider in EXTERNAL or settings.ai_fallback_models.get(feature):
            return await asyncio.to_thread(self._dispatch, admission, payload, feature)
        async with self.observe_async(admission) as usage:
            data = await OllamaAdapter.send_async(client, url, self.ollama_payload(payload, call))
            self.metadata(usage.ollama, data)
            return data

    async def openai(self, llm, messages, *, replay_safe=True):
        model = getattr(llm, "model_name", settings.openai_model)
        output = getattr(llm, "max_tokens", None) or 1000
        provider = llm.provider if isinstance(llm, CompletionTarget) else "openai"
        roles = {"human": "user", "ai": "assistant", "system": "system"}
        inputs = [{"role": roles.get(getattr(item, "type", "human"), "user"), "content": getattr(item, "content", "")}
                  for group in messages for item in group]
        admission = await asyncio.to_thread(self.prepare, provider, model, inputs, output)
        call = admission.call
        if not isinstance(llm, CompletionTarget) and call.provider == provider:
            # Existing test/extension callers can supply their own adapter.
            async with self.observe_async(admission) as usage:
                response = await llm.agenerate(messages)
                self.metadata(usage.openai, response)
                return response
        payload = {"model": call.model, "messages": call.inputs, "stream": False,
                   "options": {"num_predict": call.output, "temperature": getattr(llm, "temperature", 0)}}
        data = await asyncio.to_thread(self._dispatch, admission, payload, _feature.get(), replay_safe=replay_safe)
        text = data["message"]["content"]
        return SimpleNamespace(generations=[[SimpleNamespace(text=text)]])


gateway = AiGateway()
