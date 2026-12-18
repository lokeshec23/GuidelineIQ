# backend/rules/llm_adapter.py
import json
import os
import re
from typing import Any, Dict, Optional, Tuple

from openai import (
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    InternalServerError,
    NotFoundError,
    PermissionDeniedError,
    RateLimitError,
)

from glrules.extraction.llm import LLMError
from utils.llm_provider import LLMProvider
from utils.logger import setup_logger

logger = setup_logger(__name__)


def _strip_json_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*\n?", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\n?```\s*$", "", text)
    return text.strip()


def _classify_llm_exception(exc: Exception) -> Tuple[str, int]:
    """Convert raw OpenAI/network exceptions into clear, user-facing messages and HTTP status codes."""
    root = exc.__cause__ or exc
    msg = str(root).strip() or str(exc).strip()
    lower = msg.lower()

    if isinstance(root, AuthenticationError) or "401" in lower or "invalid subscription key" in lower or "incorrect api key" in lower:
        return "Azure OpenAI authentication failed. Please verify the API key in Settings.", 401
    if isinstance(root, PermissionDeniedError) or "403" in lower:
        return "Access denied by Azure OpenAI. Please verify your permissions and endpoint configuration.", 403
    if isinstance(root, NotFoundError) or "deploymentnotfound" in lower or "resource not found" in lower:
        return "Azure OpenAI deployment or endpoint was not found. Please check your endpoint and deployment name in Settings.", 400
    if isinstance(root, RateLimitError) or "429" in lower or "rate limit" in lower or "quota" in lower:
        return "Azure OpenAI rate limit or quota exceeded. Please wait a moment and try again.", 429
    if isinstance(root, APITimeoutError) or "timed out" in lower or "timeout" in lower:
        return "Azure OpenAI request timed out. Please try again.", 504
    if isinstance(root, APIConnectionError) or "connection error" in lower or "name or service not known" in lower or "getaddrinfo" in lower:
        return "Could not connect to the Azure OpenAI endpoint. Please verify the endpoint URL and network connectivity.", 502
    if isinstance(root, BadRequestError):
        if "content_filter" in lower or "content management policy" in lower:
            return "The AI model blocked part of the guideline due to content filtering.", 400
        if "context_length" in lower or "maximum context length" in lower or "tokens" in lower:
            return "A guideline page window exceeded the model's maximum context length.", 400
        return f"Azure OpenAI rejected the request: {msg}", 400
    if isinstance(root, InternalServerError):
        return "Azure OpenAI service encountered a temporary server error. Please try again.", 502
    return f"AI model request failed: {msg}", 502


class GuidelineIQLLMClient:
    """Adapter implementing glrules.extraction.llm.LLMClient using GuidelineIQ's LLMProvider."""

    def __init__(self, user_settings: Optional[Dict[str, Any]] = None):
        settings = user_settings or {}
        api_key = (
            settings.get("openai_api_key")
            or os.getenv("AZURE_OPENAI_API_KEY")
            or os.getenv("OPENAI_API_KEY")
        )
        endpoint = settings.get("openai_endpoint") or os.getenv("AZURE_OPENAI_ENDPOINT")
        deployment = (
            settings.get("openai_deployment")
            or os.getenv("AZURE_OPENAI_DEPLOYMENT_NAME")
            or os.getenv("AZURE_OPENAI_DEPLOYMENT")
        )
        model = (
            settings.get("default_model_name")
            or settings.get("model")
            or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o")
        )

        missing = []
        if not api_key:
            missing.append("API key (openai_api_key / AZURE_OPENAI_API_KEY)")
        if not endpoint:
            missing.append("endpoint (openai_endpoint / AZURE_OPENAI_ENDPOINT)")
        if not deployment:
            missing.append("deployment name (openai_deployment / AZURE_OPENAI_DEPLOYMENT)")
        if missing:
            err = LLMError(
                f"Azure OpenAI credentials are not configured: missing {', '.join(missing)}. Please configure them in Settings."
            )
            err.status_code = 400
            raise err

        if not str(endpoint).strip().lower().startswith(("http://", "https://")):
            err = LLMError("Azure OpenAI endpoint must be a valid http:// or https:// URL.")
            err.status_code = 400
            raise err

        try:
            self._provider = LLMProvider(
                provider="openai",
                api_key=api_key,
                model=model,
                temperature=0.0,
                max_tokens=8192,
                azure_endpoint=str(endpoint).strip(),
                azure_deployment=str(deployment).strip(),
            )
        except Exception as exc:
            err = LLMError(f"Failed to initialize Azure OpenAI client: {exc}")
            err.status_code = 400
            raise err from exc

    def complete_json(self, system: str, user: str) -> dict:
        try:
            raw = self._provider.generate(system, user)
        except Exception as exc:
            logger.error(f"[GLRules LLM] Generation failed: {exc}")
            friendly_msg, status_code = _classify_llm_exception(exc)
            err = LLMError(friendly_msg)
            err.status_code = status_code
            raise err from exc

        cleaned = _strip_json_fences(raw or "")
        if not cleaned:
            err = LLMError("Model returned an empty response instead of JSON.")
            err.status_code = 502
            raise err

        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            # Attempt extracting first JSON object if extra prose surrounded it
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if match:
                try:
                    parsed = json.loads(match.group(0))
                except json.JSONDecodeError as inner_exc:
                    err = LLMError(f"Model returned invalid JSON: {inner_exc}")
                    err.status_code = 502
                    raise err from inner_exc
            else:
                err = LLMError(f"Model returned a non-JSON response: {exc}")
                err.status_code = 502
                raise err from exc

        if not isinstance(parsed, dict):
            err = LLMError(f"Expected a JSON object from the model, got {type(parsed).__name__}.")
            err.status_code = 502
            raise err
        return parsed
