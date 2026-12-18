# backend/rules/schemas.py
from typing import Any, Dict, List, Optional
from pydantic import BaseModel


class EditRuleRequest(BaseModel):
    title: Optional[str] = None
    human_readable: Optional[str] = None
    applies_to: Optional[str] = None
    threshold: Optional[str] = None
    if_it_fails: Optional[str] = None
    category: Optional[str] = None
    machine: Optional[Dict[str, Any]] = None
    not_testable_reason: Optional[str] = None


class RegistrySummary(BaseModel):
    id: str
    guideline_id: str
    guideline_name: str
    version_label: Optional[str] = None
    lender: Optional[str] = None
    prompt_version: Optional[str] = None
    rule_count: int = 0
    executable_count: int = 0
    signed_off_count: int = 0
    created_by: Optional[str] = None
    created_at: Optional[str] = None


class RunSummaryItem(BaseModel):
    id: str
    registry_id: str
    tape_filename: str
    started_by: Optional[str] = None
    started_at: Optional[str] = None
    status: str
    summary: Dict[str, Any]
