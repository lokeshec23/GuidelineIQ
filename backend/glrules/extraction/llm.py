"""The only place the module talks to a language model.

GuidelineIQ already has an LLM / RAG service. Implement `LLMClient.complete_json` as a thin adapter over it.
This module does not assume any particular endpoint, SDK or method name of GuidelineIQ: the adapter is the
development team's to write (see docs/02_architecture_and_integration.md, section 'The one adapter you must write').

Rules for the adapter
  * Send only guideline text and the prompts in prompts.py. Never send loan data.
  * Use temperature 0 (or the lowest the service allows) and ask for JSON only.
  * Return the parsed JSON object. Raise LLMError if the reply is not valid JSON.
"""
import json
from typing import Protocol


class LLMError(Exception):
    pass


class LLMClient(Protocol):
    def complete_json(self, system: str, user: str) -> dict:
        ...


class ReplayClient:
    """Test double: returns canned replies in order. Used by the tests; also handy for demos without a model."""

    def __init__(self, replies):
        self.replies, self.calls = list(replies), []

    def complete_json(self, system, user):
        self.calls.append((system, user))
        if not self.replies:
            raise LLMError("no more canned replies")
        r = self.replies.pop(0)
        return json.loads(r) if isinstance(r, str) else r
