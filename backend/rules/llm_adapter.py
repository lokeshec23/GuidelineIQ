# backend/rules/llm_adapter.py
import json
import os
import re
from typing import Any, Dict, Optional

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
        model = settings.get("model") or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o")

        if not all([api_key, endpoint, deployment]):
            raise LLMError(
                "Azure OpenAI credentials (AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT) are not configured."
            )

        self._provider = LLMProvider(
            provider="openai",
            api_key=api_key,
            model=model,
            temperature=0.0,
            max_tokens=8192,
            azure_endpoint=endpoint,
            azure_deployment=deployment,
        )

    def complete_json(self, system: str, user: str) -> dict:
        try:
            raw = self._provider.generate(system, user)
        except Exception as exc:
            logger.error(f"[GLRules LLM] Generation failed: {exc}")
            raise LLMError(str(exc)) from exc

        cleaned = _strip_json_fences(raw or "")
        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            # Attempt extracting first JSON object if extra prose surrounded it
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if match:
                try:
                    parsed = json.loads(match.group(0))
                except json.JSONDecodeError as inner_exc:
                    raise LLMError(f"Model returned invalid JSON: {inner_exc}") from inner_exc
            else:
                raise LLMError(f"Model returned non-JSON response: {exc}") from exc

        if not isinstance(parsed, dict):
            raise LLMError(f"Expected JSON object from model, got {type(parsed).__name__}")
        return parsed
