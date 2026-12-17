from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sql_database import get_db
from models.sql_models import Investor
from auth.middleware import require_admin
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import datetime

router = APIRouter(prefix="/investors", tags=["Investors"])

# --- Schemas ---
class InvestorBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)

class InvestorCreate(InvestorBase):
    pass

class InvestorUpdate(InvestorBase):
    pass

class InvestorResponse(InvestorBase):
    id: str
    created_at: Optional[datetime.datetime]
    updated_at: Optional[datetime.datetime]
    
    class Config:
        from_attributes = True

class InvestorPaginatedResponse(BaseModel):
    items: List[InvestorResponse]
    total: int
    page: int
    pageSize: int
    filter_options: Optional[Dict[str, List[Any]]] = None

# --- Routes ---

from utils.pagination import paginate_query, PaginationParams
from utils.cache import get_cached, set_cached, invalidate_namespace

@router.get("", response_model=InvestorPaginatedResponse)
async def list_investors(
    params: PaginationParams = Depends(),
    db: AsyncSession = Depends(get_db)
):
    cache_key = (
        params.page,
        params.pageSize,
        params.search,
        params.sortField,
        params.sortOrder,
        params.filters,
    )
    cached = get_cached("investors", cache_key)
    if cached is not None:
        return cached

    query = select(Investor)
    result = await paginate_query(db, query, Investor, params, search_fields=["name"])
    serialized = {
        **result,
        "items": [InvestorResponse.model_validate(item).model_dump() for item in result["items"]],
    }
    set_cached("investors", cache_key, serialized)
    return serialized

@router.post("", response_model=InvestorResponse)
async def create_investor(
    investor: InvestorCreate, 
    db: AsyncSession = Depends(get_db),
    admin_user = Depends(require_admin)
):
    # Check for existing name
    existing = await db.execute(select(Investor).where(Investor.name == investor.name))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Investor with this name already exists")
        
    new_investor = Investor(name=investor.name)
    db.add(new_investor)
    await db.commit()
    await db.refresh(new_investor)
    invalidate_namespace("investors")
    return new_investor

@router.put("/{investor_id}", response_model=InvestorResponse)
async def update_investor(
    investor_id: str,
    investor: InvestorUpdate,
    db: AsyncSession = Depends(get_db),
    admin_user = Depends(require_admin)
):
    result = await db.execute(select(Investor).where(Investor.id == investor_id))
    db_investor = result.scalar_one_or_none()
    if not db_investor:
        raise HTTPException(status_code=404, detail="Investor not found")
        
    # Check for name conflict
    existing = await db.execute(select(Investor).where(Investor.name == investor.name))
    existing_scalar = existing.scalar_one_or_none()
    if existing_scalar and existing_scalar.id != investor_id:
        raise HTTPException(status_code=400, detail="Investor with this name already exists")
    
    db_investor.name = investor.name
    await db.commit()
    await db.refresh(db_investor)
    invalidate_namespace("investors")
    return db_investor

@router.delete("/{investor_id}")
async def delete_investor(
    investor_id: str,
    db: AsyncSession = Depends(get_db),
    admin_user = Depends(require_admin)
):
    result = await db.execute(select(Investor).where(Investor.id == investor_id))
    db_investor = result.scalar_one_or_none()
    if not db_investor:
        raise HTTPException(status_code=404, detail="Investor not found")
    
    await db.delete(db_investor)
    await db.commit()
    invalidate_namespace("investors")
    return {"message": "Investor deleted successfully"}
