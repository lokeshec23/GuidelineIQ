from pydantic import BaseModel, ConfigDict, field_validator
from typing import Optional, List, Dict, Any
from datetime import datetime

GUIDELINE_TYPE_OPTIONS = ["All", "DSCR", "Full Doc", "Alt Doc"]

class DSCRParameterBase(BaseModel):
    parameter: str
    category: str
    subcategory: Optional[str] = "Feature Eligibility"
    ppe_field: Optional[str] = None
    guideline_type: List[str] = ["All"]
    investor_id: Optional[str] = None
    is_active: Optional[bool] = True

    @field_validator("guideline_type", mode="before")
    @classmethod
    def process_guideline_type(cls, v):
        if v is None:
            return ["All"]
        if isinstance(v, str):
            try:
                import json
                return json.loads(v)
            except:
                return [v]
        return v

class DSCRParameterCreate(DSCRParameterBase):
    pass

class DSCRParameterUpdate(BaseModel):
    parameter: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    ppe_field: Optional[str] = None
    guideline_type: Optional[List[str]] = None
    investor_id: Optional[str] = None
    is_active: Optional[bool] = None

class DSCRParameterResponse(DSCRParameterBase):
    id: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class DSCRParameterBulkCreate(BaseModel):
    parameters: List[DSCRParameterCreate]

class BatchImportRequest(BaseModel):
    parameter_ids: List[str]
    target_investor_id: str

class DSCRParameterPaginatedResponse(BaseModel):
    items: List[DSCRParameterResponse]
    total: int
    page: int
    pageSize: int
    breakdown: Optional[Dict[str, int]] = None
    filter_options: Optional[Dict[str, List[Any]]] = None
