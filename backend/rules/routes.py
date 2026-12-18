# backend/rules/routes.py
import asyncio
import io
import json
import os
import shutil
import tempfile
import time
import uuid
from typing import AsyncGenerator, Dict, List, Optional

import pdfplumber
from fastapi import APIRouter, BackgroundTasks, Depends, File as FastAPIFile, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from auth.dependencies import get_current_user
from glrules.api import service as glr_service
from glrules.extraction.llm import LLMError
from glrules.registry_io import diff_registries
from glrules.tape.loader import TapeFormatError, UnmaskedFileError
from models.sql_models import File as DBFile, IngestHistory, User, UserSettings
from rules.llm_adapter import GuidelineIQLLMClient
from rules.models import GLRRegistry, GLRRuleReview, GLRRun, GLRRunLoan
from rules.schemas import EditRuleRequest, RegistrySummary, RunSummaryItem
from rules.store_adapter import (
    GLRULES_SAMPLES_DIR,
    GLRULES_STORAGE_ROOT,
    get_file_store,
    record_rule_review,
    save_registry_to_db,
    save_run_to_db,
    sync_registry_to_filestore,
    sync_run_to_filestore,
)
from sql_database import AsyncSessionLocal, get_db
from utils.logger import setup_logger
from utils.progress import progress_lock, progress_store

logger = setup_logger(__name__)

router = APIRouter(prefix="/rules", tags=["Guideline Rules"])


def _user_identity(user) -> str:
    return getattr(user, "username", None) or getattr(user, "email", None) or str(user.id)


async def _resolve_usernames(db: AsyncSession, identities: List[Optional[str]]) -> Dict[str, str]:
    """Map stored user emails to their User.username (falling back to email local-part)."""
    emails = {
        val.strip().lower()
        for val in identities
        if isinstance(val, str) and "@" in val
    }
    if not emails:
        return {}
    res = await db.execute(
        select(User.email, User.username).where(User.email.in_(list(emails)))
    )
    mapping: Dict[str, str] = {}
    for email, username in res.all():
        if email:
            mapping[email.lower()] = username or email.split("@")[0]
    return mapping


def _display_username(identity: Optional[str], email_map: Dict[str, str]) -> Optional[str]:
    if not identity:
        return identity
    if "@" in identity:
        key = identity.strip().lower()
        return email_map.get(key) or identity.split("@")[0]
    return identity


def _safe_json_loads(raw: Optional[str], default=None, label: str = "data"):
    if not raw:
        return {} if default is None else default
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError) as exc:
        logger.error(f"[GLRules] Corrupted JSON in stored {label}: {exc}")
        raise HTTPException(
            status_code=500,
            detail=f"Stored {label} is corrupted and cannot be read.",
        )


def _extract_pdf_pages_from_bytes(pdf_bytes: bytes) -> List[str]:
    if not pdf_bytes:
        raise ValueError("The uploaded PDF file is empty.")
    pages: List[str] = []
    try:
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            for page in pdf.pages:
                pages.append(page.extract_text() or "")
    except Exception as exc:
        msg = str(exc).lower()
        name = type(exc).__name__.lower()
        if "password" in name or "password" in msg or "encrypted" in msg:
            raise ValueError(
                "The PDF file is password-protected or encrypted and cannot be read."
            ) from exc
        raise ValueError(
            "Unable to read the PDF file. Please ensure it is a valid, uncorrupted PDF."
        ) from exc
    return pages


def _registry_summary(
    db_reg: GLRRegistry, email_map: Optional[Dict[str, str]] = None
) -> RegistrySummary:
    reg = _safe_json_loads(db_reg.registry_json, default={}, label="registry")
    rules = reg.get("rules", [])
    executable = sum(1 for r in rules if r.get("machine") is not None)
    signed_off = sum(1 for r in rules if r.get("review_status") == "signed_off")
    return RegistrySummary(
        id=db_reg.id,
        guideline_id=db_reg.guideline_id,
        guideline_name=db_reg.guideline_name,
        version_label=db_reg.version_label,
        lender=db_reg.lender,
        prompt_version=db_reg.prompt_version,
        rule_count=len(rules),
        executable_count=executable,
        signed_off_count=signed_off,
        created_by=_display_username(db_reg.created_by, email_map or {}),
        created_at=db_reg.created_at.isoformat() if db_reg.created_at else None,
    )


@router.get("/registries", response_model=List[RegistrySummary])
async def list_registries(
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(GLRRegistry).order_by(GLRRegistry.created_at.desc()))
    rows = result.scalars().all()
    email_map = await _resolve_usernames(db, [r.created_by for r in rows])
    return [_registry_summary(r, email_map) for r in rows]


@router.get("/registries/{rid}")
async def get_registry_detail(
    rid: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")
    return {
        "registry_id": db_reg.id,
        "registry": _safe_json_loads(db_reg.registry_json, default={}, label="registry"),
        "rejected": _safe_json_loads(db_reg.rejected_json, default=[], label="rejected candidates"),
        "log": _safe_json_loads(db_reg.log_json, default=[], label="extraction log"),
    }


@router.get("/registries/{rid}/diff/{other_rid}")
async def diff_two_registries(
    rid: str,
    other_rid: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Compare two guideline rule registries (base=rid, target=other_rid) using glrules.registry_io.diff_registries."""
    res_base = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    base_reg = res_base.scalar_one_or_none()
    if not base_reg:
        raise HTTPException(status_code=404, detail=f"Base registry {rid} not found")

    res_target = await db.execute(select(GLRRegistry).where(GLRRegistry.id == other_rid))
    target_reg = res_target.scalar_one_or_none()
    if not target_reg:
        raise HTTPException(status_code=404, detail=f"Target registry {other_rid} not found")

    old_obj = _safe_json_loads(base_reg.registry_json, default={}, label="base registry")
    new_obj = _safe_json_loads(target_reg.registry_json, default={}, label="target registry")
    raw_diff = diff_registries(old_obj, new_obj)

    return {
        "base": {
            "id": base_reg.id,
            "guideline_name": base_reg.guideline_name,
            "version_label": base_reg.version_label,
        },
        "target": {
            "id": target_reg.id,
            "guideline_name": target_reg.guideline_name,
            "version_label": target_reg.version_label,
        },
        "diff": {
            "added": raw_diff["added"],
            "removed": raw_diff["removed"],
            "unchanged": [
                {"old_id": pair[0], "new_id": pair[1]} for pair in raw_diff["unchanged"]
            ],
            "changed": [
                {"old_id": item[0], "new_id": item[1], "fields": item[2]}
                for item in raw_diff["changed"]
            ],
        },
    }


@router.delete("/registries")
async def delete_all_registries(
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    reg_ids = (await db.execute(select(GLRRegistry.id))).scalars().all()
    run_ids = (await db.execute(select(GLRRun.id))).scalars().all()

    if reg_ids or run_ids:
        try:
            await db.execute(sa_delete(GLRRunLoan))
            await db.execute(sa_delete(GLRRun))
            await db.execute(sa_delete(GLRRuleReview))
            await db.execute(sa_delete(GLRRegistry))
            await db.commit()
        except Exception as exc:
            await db.rollback()
            logger.exception(f"[GLRules] Failed to delete all registries: {exc}")
            raise HTTPException(
                status_code=500, detail=f"Failed to delete rule registries: {exc}"
            )

        for rid in reg_ids:
            reg_dir = os.path.join(GLRULES_STORAGE_ROOT, "registry", rid)
            if os.path.isdir(reg_dir):
                shutil.rmtree(reg_dir, ignore_errors=True)

        for run_id in run_ids:
            run_dir = os.path.join(GLRULES_STORAGE_ROOT, "run", run_id)
            if os.path.isdir(run_dir):
                shutil.rmtree(run_dir, ignore_errors=True)

    logger.info(
        f"[GLRules] All registries ({len(reg_ids)}) deleted by {_user_identity(current_user)}"
    )
    return {"status": "deleted", "deleted_count": len(reg_ids)}


@router.delete("/registries/{rid}")
async def delete_registry(
    rid: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    try:
        await db.delete(db_reg)
        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed to delete registry {rid}: {exc}")
        raise HTTPException(
            status_code=500, detail=f"Failed to delete rule registry: {exc}"
        )

    reg_dir = os.path.join(GLRULES_STORAGE_ROOT, "registry", rid)
    if os.path.isdir(reg_dir):
        shutil.rmtree(reg_dir, ignore_errors=True)

    logger.info(f"[GLRules] Registry {rid} deleted by {_user_identity(current_user)}")
    return {"status": "deleted", "registry_id": rid}


def _set_extract_progress(
    session_id: str,
    progress: int,
    message: str,
    *,
    status: str = "processing",
    **extra,
) -> None:
    """Update rule extraction progress in the shared progress store."""
    clamped = max(0, min(100, int(progress)))
    with progress_lock:
        current = dict(progress_store.get(session_id, {}))
        current.update(
            {
                "kind": "rules_extract",
                "status": status,
                "progress": clamped,
                "message": message,
                "updated_at": time.time(),
                **extra,
            }
        )
        progress_store[session_id] = current


def _prune_stale_extract_progress(ttl_seconds: float = 600.0) -> None:
    """Remove completed/failed extraction progress entries older than ttl_seconds."""
    cutoff = time.time() - ttl_seconds
    with progress_lock:
        stale = [
            sid
            for sid, data in progress_store.items()
            if data.get("kind") == "rules_extract"
            and data.get("status") in ("completed", "failed", "cancelled")
            and data.get("updated_at", 0) < cutoff
        ]
        for sid in stale:
            del progress_store[sid]


def _parse_pages_from_sources(
    pdf_bytes_list: List[bytes], preview_fallback: List[str]
) -> List[str]:
    """Extract text pages from raw PDF byte payloads or fall back to ingested snippets."""
    pages: List[str] = []
    for pdf_bytes in pdf_bytes_list:
        pages.extend(_extract_pdf_pages_from_bytes(pdf_bytes))
    if not pages and preview_fallback:
        pages.extend(preview_fallback)
    return pages


async def _load_effective_llm_settings(db: AsyncSession, current_user) -> dict:
    us_res = await db.execute(
        select(UserSettings).where(UserSettings.user_id == str(current_user.id))
    )
    us = us_res.scalar_one_or_none()
    user_settings = (us.settings_json or {}) if us else {}
    has_creds = all(
        user_settings.get(k)
        for k in ("openai_api_key", "openai_endpoint", "openai_deployment")
    )
    if has_creds:
        return user_settings

    # Fall back to admin settings when current user has not configured provider keys
    admin_res = await db.execute(select(User).where(User.role == "admin").limit(1))
    admin_user = admin_res.scalar_one_or_none()
    if not admin_user:
        admin_res = await db.execute(select(User).where(User.is_admin == True).limit(1))
        admin_user = admin_res.scalar_one_or_none()
    if admin_user and str(admin_user.id) != str(current_user.id):
        admin_us_res = await db.execute(
            select(UserSettings).where(UserSettings.user_id == str(admin_user.id))
        )
        admin_us = admin_us_res.scalar_one_or_none()
        if admin_us and admin_us.settings_json:
            merged = dict(admin_us.settings_json)
            merged.update({k: v for k, v in user_settings.items() if v is not None})
            return merged
    return user_settings


async def _prepare_extraction_inputs(
    db: AsyncSession,
    current_user,
    ingest_id: Optional[str],
    guideline_id: Optional[str],
    guideline_name: Optional[str],
    version_label: str,
    lender: str,
    file: Optional[UploadFile],
):
    """Validate upload or ingest source, load bytes/fallback text, and build LLM client."""
    pdf_bytes_list: List[bytes] = []
    preview_fallback: List[str] = []
    meta_id = guideline_id
    meta_name = guideline_name
    meta_version = version_label
    meta_lender = lender

    if file is not None:
        filename = file.filename or ""
        if not filename.lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail="Only PDF guideline files are supported for rule extraction.",
            )
        pdf_bytes = await file.read()
        if not pdf_bytes:
            raise HTTPException(
                status_code=400,
                detail="The uploaded PDF file is empty.",
            )
        pdf_bytes_list.append(pdf_bytes)
        base_name = os.path.splitext(filename)[0]
        meta_id = meta_id or base_name.upper().replace(" ", "_")[:24]
        meta_name = meta_name or base_name
    elif ingest_id:
        ing_res = await db.execute(select(IngestHistory).where(IngestHistory.id == ingest_id))
        ing = ing_res.scalar_one_or_none()
        if not ing:
            raise HTTPException(status_code=404, detail="Ingest record not found")
        meta_id = meta_id or (ing.investor or "GL").upper().replace(" ", "_")[:24]
        meta_name = meta_name or (ing.uploaded_file or f"{ing.investor} {ing.version}".strip())
        meta_version = ing.version or meta_version
        meta_lender = ing.investor or meta_lender

        pdf_files = ing.pdf_files or []
        if pdf_files:
            for pf in pdf_files:
                fid = pf.get("file_id") or pf.get("id")
                if fid:
                    f_res = await db.execute(select(DBFile).where(DBFile.id == fid))
                    db_file = f_res.scalar_one_or_none()
                    if db_file and db_file.content:
                        pdf_bytes_list.append(db_file.content)
        elif ing.gridfs_file_id:
            f_res = await db.execute(select(DBFile).where(DBFile.id == ing.gridfs_file_id))
            db_file = f_res.scalar_one_or_none()
            if db_file and db_file.content:
                pdf_bytes_list.append(db_file.content)

        if not pdf_bytes_list and ing.preview_data:
            for item in ing.preview_data:
                if isinstance(item, dict):
                    txt = " | ".join(f"{k}: {v}" for k, v in item.items() if v)
                    if txt:
                        preview_fallback.append(txt)

        if not pdf_bytes_list and not preview_fallback:
            raise HTTPException(
                status_code=400,
                detail="No PDF file or extracted text was found for the selected ingest record.",
            )
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide either a PDF file upload or an ingest_id.",
        )

    user_settings = await _load_effective_llm_settings(db, current_user)

    try:
        llm = GuidelineIQLLMClient(user_settings=user_settings)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    guideline_meta = {
        "id": meta_id or "GL",
        "name": meta_name or "Guideline",
        "version_label": meta_version,
        "lender": meta_lender,
    }
    return pdf_bytes_list, preview_fallback, guideline_meta, llm, _user_identity(current_user)


async def _run_extract_rules_background(
    session_id: str,
    pdf_bytes_list: List[bytes],
    preview_fallback: List[str],
    guideline_meta: Dict[str, str],
    llm: GuidelineIQLLMClient,
    user_id: str,
) -> None:
    """Background worker for rule extraction that streams granular progress updates."""
    try:
        _set_extract_progress(
            session_id,
            8,
            "Parsing guideline pages...",
            phase="preparing",
        )
        pages = await asyncio.to_thread(
            _parse_pages_from_sources, pdf_bytes_list, preview_fallback
        )
        if not any(p.strip() for p in pages):
            _set_extract_progress(
                session_id,
                0,
                "No readable text pages were found in the guideline.",
                status="failed",
                phase="failed",
                error="No readable text pages were found in the guideline.",
            )
            return

        _set_extract_progress(
            session_id,
            12,
            f"Parsed {len(pages)} page(s). Preparing extraction windows...",
            phase="preparing",
            total_pages=len(pages),
        )

        store = get_file_store()

        def on_progress(pct: int, msg: str, **meta) -> None:
            _set_extract_progress(session_id, pct, msg, status="processing", **meta)

        rid = await asyncio.to_thread(
            glr_service.extract_for_guideline_version,
            store,
            llm,
            guideline_meta,
            pages,
            user_id,
            on_progress,
        )

        store_obj = store.get_json("registry", rid)
        rule_count = len(store_obj.get("registry", {}).get("rules", []))
        rejected_count = len(store_obj.get("rejected", []))
        _set_extract_progress(
            session_id,
            97,
            f"Saving rule registry ({rule_count} rules)...",
            phase="saving",
            rules_kept=rule_count,
            rules_rejected=rejected_count,
        )

        if AsyncSessionLocal is None:
            raise RuntimeError("Database session factory is not initialized")

        async with AsyncSessionLocal() as bg_db:
            await save_registry_to_db(bg_db, rid, store_obj, user_id)

        result_payload = {
            "registry_id": rid,
            "registry": store_obj["registry"],
            "rejected": store_obj.get("rejected", []),
            "log": store_obj.get("log", []),
        }
        _set_extract_progress(
            session_id,
            100,
            f"Extracted {rule_count} rules ({rejected_count} rejected).",
            status="completed",
            phase="completed",
            rules_kept=rule_count,
            rules_rejected=rejected_count,
            result=result_payload,
        )
    except (ValueError, LLMError) as exc:
        logger.error(f"[GLRules] Background extraction failed ({session_id[:8]}): {exc}")
        _set_extract_progress(
            session_id,
            0,
            str(exc),
            status="failed",
            phase="failed",
            error=str(exc),
        )
    except Exception as exc:
        logger.exception(f"[GLRules] Background extraction failed ({session_id[:8]}): {exc}")
        _set_extract_progress(
            session_id,
            0,
            f"Rule extraction failed: {exc}",
            status="failed",
            phase="failed",
            error=f"Rule extraction failed: {exc}",
        )


@router.post("/extract/start")
async def start_extract_rules(
    background_tasks: BackgroundTasks,
    ingest_id: Optional[str] = Form(None),
    guideline_id: Optional[str] = Form(None),
    guideline_name: Optional[str] = Form(None),
    version_label: str = Form("v1.0"),
    lender: str = Form(""),
    file: Optional[UploadFile] = FastAPIFile(None),
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Start rule extraction asynchronously and return a session_id for progress streaming."""
    _prune_stale_extract_progress()
    pdf_bytes_list, preview_fallback, guideline_meta, llm, user_id = (
        await _prepare_extraction_inputs(
            db,
            current_user,
            ingest_id,
            guideline_id,
            guideline_name,
            version_label,
            lender,
            file,
        )
    )

    session_id = str(uuid.uuid4())
    _set_extract_progress(
        session_id,
        4,
        "Queued rule extraction...",
        status="processing",
        phase="preparing",
        completed_chunks=0,
        total_chunks=0,
        total_pages=0,
        candidates_found=0,
    )

    background_tasks.add_task(
        _run_extract_rules_background,
        session_id=session_id,
        pdf_bytes_list=pdf_bytes_list,
        preview_fallback=preview_fallback,
        guideline_meta=guideline_meta,
        llm=llm,
        user_id=user_id,
    )

    return {
        "status": "processing",
        "message": "Rule extraction started",
        "session_id": session_id,
    }


@router.get("/extract/progress/{session_id}")
async def extract_rules_progress_stream(session_id: str):
    """Stream rule extraction progress updates via Server-Sent Events."""
    async def event_generator() -> AsyncGenerator[str, None]:
        last_snapshot = None
        last_heartbeat = time.time()
        retry_count = 0
        max_retries = 3600

        missing_retries = 0
        max_missing_retries = 25

        try:
            while retry_count < max_retries:
                with progress_lock:
                    raw = progress_store.get(session_id)
                    progress_data = dict(raw) if raw else None

                if not progress_data:
                    missing_retries += 1
                    if missing_retries >= max_missing_retries:
                        not_found_payload = {
                            "kind": "rules_extract",
                            "status": "failed",
                            "progress": 0,
                            "phase": "failed",
                            "message": "Extraction session not found or expired.",
                            "error": "Extraction session not found or expired.",
                        }
                        yield f"data: {json.dumps(not_found_payload)}\n\n"
                        break
                    await asyncio.sleep(0.4)
                    retry_count += 1
                    continue

                missing_retries = 0
                snapshot = (
                    progress_data.get("progress"),
                    progress_data.get("status"),
                    progress_data.get("message"),
                    progress_data.get("completed_chunks"),
                    progress_data.get("error"),
                )
                if snapshot != last_snapshot:
                    last_snapshot = snapshot
                    yield f"data: {json.dumps(progress_data, default=str)}\n\n"
                    retry_count = 0
                    last_heartbeat = time.time()
                elif time.time() - last_heartbeat > 15:
                    yield ": ping\n\n"
                    last_heartbeat = time.time()

                if progress_data.get("status") in ("completed", "failed", "cancelled"):
                    await asyncio.sleep(0.5)
                    break

                await asyncio.sleep(0.35)
                retry_count += 1
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception(f"[GLRules] SSE stream error ({session_id[:8]}): {exc}")
            err_payload = {
                "kind": "rules_extract",
                "status": "failed",
                "progress": 0,
                "phase": "failed",
                "message": f"Extraction stream failed: {exc}",
                "error": f"Extraction stream failed: {exc}",
            }
            yield f"data: {json.dumps(err_payload, default=str)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/extract/status/{session_id}")
async def get_extract_rules_status(session_id: str):
    """Poll current rule extraction progress and result (fallback when SSE is unavailable)."""
    with progress_lock:
        raw = progress_store.get(session_id)
        data = dict(raw) if raw else None
    if not data:
        raise HTTPException(status_code=404, detail="Extraction session not found")
    return data


@router.post("/extract")
async def extract_rules(
    ingest_id: Optional[str] = Form(None),
    guideline_id: Optional[str] = Form(None),
    guideline_name: Optional[str] = Form(None),
    version_label: str = Form("v1.0"),
    lender: str = Form(""),
    file: Optional[UploadFile] = FastAPIFile(None),
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Extract documents, data elements, and human+machine rules from an ingested or uploaded PDF."""
    pdf_bytes_list, preview_fallback, guideline_meta, llm, user_id = (
        await _prepare_extraction_inputs(
            db,
            current_user,
            ingest_id,
            guideline_id,
            guideline_name,
            version_label,
            lender,
            file,
        )
    )
    try:
        pages = await asyncio.to_thread(
            _parse_pages_from_sources, pdf_bytes_list, preview_fallback
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not any(p.strip() for p in pages):
        raise HTTPException(status_code=400, detail="No readable text pages were found in the guideline.")

    store = get_file_store()

    try:
        rid = await asyncio.to_thread(
            glr_service.extract_for_guideline_version,
            store,
            llm,
            guideline_meta,
            pages,
            user_id,
        )
    except LLMError as exc:
        logger.error(f"[GLRules] Extraction LLM failed: {exc}")
        raise HTTPException(status_code=getattr(exc, "status_code", 502), detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception(f"[GLRules] Extraction failed: {exc}")
        raise HTTPException(status_code=500, detail=f"Rule extraction failed: {exc}")

    store_obj = store.get_json("registry", rid)
    try:
        await save_registry_to_db(db, rid, store_obj, user_id)
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed saving registry {rid} to DB: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to save extracted rule registry: {exc}")

    return {
        "registry_id": rid,
        "registry": store_obj["registry"],
        "rejected": store_obj.get("rejected", []),
        "log": store_obj.get("log", []),
    }


@router.patch("/registries/{rid}/rules/{rule_id}")
async def edit_rule(
    rid: str,
    rule_id: str,
    body: EditRuleRequest,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No fields provided to update")

    store = sync_registry_to_filestore(db_reg)
    user_id = _user_identity(current_user)

    old_reg = _safe_json_loads(db_reg.registry_json, default={}, label="registry")
    old_rule = next((r for r in old_reg.get("rules", []) if r["id"] == rule_id), None)
    if not old_rule:
        raise HTTPException(status_code=404, detail="Rule not found")
    old_status = old_rule.get("review_status")

    try:
        updated_rule = glr_service.edit_rule(store, rid, rule_id, changes, user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except (StopIteration, FileNotFoundError):
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    try:
        await db.commit()
        await record_rule_review(db, rid, rule_id, old_status, "draft", user_id, comment=f"Edited: {', '.join(sorted(changes))}")
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed saving rule edit {rid}/{rule_id}: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to save rule update: {exc}")
    return updated_rule


@router.post("/registries/{rid}/rules/{rule_id}/advance")
async def advance_rule(
    rid: str,
    rule_id: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    store = sync_registry_to_filestore(db_reg)
    user_id = _user_identity(current_user)

    old_reg = _safe_json_loads(db_reg.registry_json, default={}, label="registry")
    old_rule = next((r for r in old_reg.get("rules", []) if r["id"] == rule_id), None)
    if not old_rule:
        raise HTTPException(status_code=404, detail="Rule not found")
    old_status = old_rule.get("review_status")

    try:
        updated_rule = glr_service.advance_rule(store, rid, rule_id, user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except (StopIteration, FileNotFoundError):
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    try:
        await db.commit()
        await record_rule_review(db, rid, rule_id, old_status, updated_rule["review_status"], user_id)
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed saving rule advance {rid}/{rule_id}: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to save rule status change: {exc}")
    return updated_rule


@router.delete("/registries/{rid}/rules/{rule_id}")
async def delete_rule(
    rid: str,
    rule_id: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    store = sync_registry_to_filestore(db_reg)
    user_id = _user_identity(current_user)

    try:
        deleted_rule = glr_service.delete_rule(store, rid, rule_id, user_id)
    except (StopIteration, FileNotFoundError):
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    db_reg.log_json = json.dumps(updated_obj.get("log", []))
    try:
        await db.commit()
        await record_rule_review(
            db,
            rid,
            rule_id,
            deleted_rule.get("review_status"),
            "deleted",
            user_id,
            comment="Deleted rule",
        )
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed deleting rule {rid}/{rule_id}: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to delete rule: {exc}")
    return {"status": "deleted", "registry_id": rid, "rule_id": rule_id}


@router.get("/registries/{rid}/repository.xlsx")
async def download_repository_xlsx(
    rid: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    store = sync_registry_to_filestore(db_reg)
    try:
        out_path = glr_service.registry_workbook(store, [rid], out_name=f"{db_reg.guideline_id}_Rule_Repository.xlsx")
    except Exception as exc:
        logger.exception(f"[GLRules] Failed generating repository workbook for {rid}: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to export Rule_Repository.xlsx: {exc}")
    return FileResponse(
        path=out_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"{db_reg.guideline_id}_Rule_Repository.xlsx",
    )


async def _execute_tape_run(db: AsyncSession, db_reg: GLRRegistry, tape_path: str, tape_filename: str, user_id: str):
    store = sync_registry_to_filestore(db_reg)
    try:
        run_id = glr_service.run_on_tape(store, db_reg.id, tape_path, user_id)
    except (UnmaskedFileError, TapeFormatError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        logger.exception(f"[GLRules] Unexpected error running tape {tape_filename}: {exc}")
        raise HTTPException(status_code=500, detail=f"Loan tape evaluation failed: {exc}")

    run_meta = store.get_json("run", run_id)
    loans = glr_service.loan_list(store, run_id)
    with open(run_meta["files"]["run_summary_json"], "r", encoding="utf-8") as f:
        summary = json.load(f)
    xlsx_path = run_meta["files"].get("loan_list_xlsx")

    reg_rules = _safe_json_loads(db_reg.registry_json, default={}, label="registry").get("rules", [])
    non_signed_off = sum(1 for r in reg_rules if r.get("review_status") != "signed_off")
    summary["review_gate"] = {
        "total_rules": len(reg_rules),
        "non_signed_off_count": non_signed_off,
        "all_signed_off": non_signed_off == 0,
    }

    try:
        await save_run_to_db(db, run_id, db_reg.id, tape_filename, user_id, summary, loans, xlsx_path)
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed saving run {run_id} to DB: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to save loan tape evaluation run: {exc}")
    return {
        "run_id": run_id,
        "registry_id": db_reg.id,
        "tape_filename": tape_filename,
        "summary": summary,
        "loans": loans,
    }


@router.post("/registries/{rid}/runs")
async def upload_and_run_tape(
    rid: str,
    file: UploadFile = FastAPIFile(...),
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    filename = file.filename or ""
    if not filename.lower().endswith(".xlsx"):
        raise HTTPException(status_code=400, detail="Loan tape must be an .xlsx file.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded loan tape file is empty.")

    tmp_dir = tempfile.mkdtemp(prefix="glr_tape_")
    try:
        # Preserve exact filename so loader's _MASKED check runs on the uploaded filename
        safe_name = os.path.basename(filename)
        tmp_path = os.path.join(tmp_dir, safe_name)
        with open(tmp_path, "wb") as f:
            f.write(content)
        return await _execute_tape_run(db, db_reg, tmp_path, safe_name, _user_identity(current_user))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@router.post("/registries/{rid}/runs/sample")
async def run_on_sample_tape(
    rid: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == rid))
    db_reg = res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    sample_path = os.path.join(GLRULES_SAMPLES_DIR, "Sample_Loan_Tape_MASKED.xlsx")
    if not os.path.exists(sample_path):
        raise HTTPException(status_code=404, detail="Sample loan tape not found on server")

    return await _execute_tape_run(
        db, db_reg, sample_path, "Sample_Loan_Tape_MASKED.xlsx", _user_identity(current_user)
    )


@router.get("/runs", response_model=List[RunSummaryItem])
async def list_runs(
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRun).order_by(GLRRun.started_at.desc()))
    rows = res.scalars().all()
    email_map = await _resolve_usernames(db, [r.started_by for r in rows])
    return [
        RunSummaryItem(
            id=r.id,
            registry_id=r.registry_id,
            tape_filename=r.tape_filename,
            started_by=_display_username(r.started_by, email_map),
            started_at=r.started_at.isoformat() if r.started_at else None,
            status=r.status,
            summary=_safe_json_loads(r.summary_json, default={}, label="run summary"),
        )
        for r in rows
    ]


@router.get("/runs/{run_id}/loan-list")
async def get_run_loan_list(
    run_id: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRun).where(GLRRun.id == run_id))
    db_run = res.scalar_one_or_none()
    if not db_run:
        raise HTTPException(status_code=404, detail="Run not found")
    return {
        "run_id": db_run.id,
        "registry_id": db_run.registry_id,
        "tape_filename": db_run.tape_filename,
        "summary": _safe_json_loads(db_run.summary_json, default={}, label="run summary"),
        "loans": _safe_json_loads(db_run.loan_list_json, default=[], label="loan list"),
    }


@router.delete("/runs")
async def delete_all_runs(
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    run_ids = (await db.execute(select(GLRRun.id))).scalars().all()
    if run_ids:
        try:
            await db.execute(sa_delete(GLRRunLoan))
            await db.execute(sa_delete(GLRRun))
            await db.commit()
        except Exception as exc:
            await db.rollback()
            logger.exception(f"[GLRules] Failed to delete all runs: {exc}")
            raise HTTPException(
                status_code=500, detail=f"Failed to delete evaluation runs: {exc}"
            )
        for run_id in run_ids:
            run_dir = os.path.join(GLRULES_STORAGE_ROOT, "run", run_id)
            if os.path.isdir(run_dir):
                shutil.rmtree(run_dir, ignore_errors=True)
    logger.info(
        f"[GLRules] All runs ({len(run_ids)}) deleted by {_user_identity(current_user)}"
    )
    return {"status": "deleted", "deleted_count": len(run_ids)}


@router.delete("/runs/{run_id}")
async def delete_run(
    run_id: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRun).where(GLRRun.id == run_id))
    db_run = res.scalar_one_or_none()
    if not db_run:
        raise HTTPException(status_code=404, detail="Run not found")

    try:
        await db.delete(db_run)
        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception(f"[GLRules] Failed to delete run {run_id}: {exc}")
        raise HTTPException(
            status_code=500, detail=f"Failed to delete evaluation run: {exc}"
        )

    run_dir = os.path.join(GLRULES_STORAGE_ROOT, "run", run_id)
    if os.path.isdir(run_dir):
        shutil.rmtree(run_dir, ignore_errors=True)

    logger.info(f"[GLRules] Run {run_id} deleted by {_user_identity(current_user)}")
    return {"status": "deleted", "run_id": run_id}


@router.get("/runs/{run_id}/loan-list.xlsx")
async def download_loan_list_xlsx(
    run_id: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRun).where(GLRRun.id == run_id))
    db_run = res.scalar_one_or_none()
    if not db_run:
        raise HTTPException(status_code=404, detail="Run not found")
    if not db_run.loan_list_xlsx_path or not os.path.exists(db_run.loan_list_xlsx_path):
        raise HTTPException(status_code=404, detail="Loan_List.xlsx not found for this run")
    return FileResponse(
        path=db_run.loan_list_xlsx_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"Loan_List_{run_id}.xlsx",
    )


@router.get("/runs/{run_id}/loans/{ref}/report.pdf")
async def download_loan_report_pdf(
    run_id: str,
    ref: str,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GLRRun).where(GLRRun.id == run_id))
    db_run = res.scalar_one_or_none()
    if not db_run:
        raise HTTPException(status_code=404, detail="Run not found")

    reg_res = await db.execute(select(GLRRegistry).where(GLRRegistry.id == db_run.registry_id))
    db_reg = reg_res.scalar_one_or_none()
    if not db_reg:
        raise HTTPException(status_code=404, detail="Registry not found")

    store = sync_run_to_filestore(db_run, db_reg)
    try:
        pdf_path = glr_service.loan_report_pdf(store, run_id, ref)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except SystemExit as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception(f"[GLRules] Failed generating PDF for {run_id}/{ref}: {exc}")
        raise HTTPException(status_code=500, detail=f"Could not generate PDF for {ref}: {exc}")

    return FileResponse(
        path=pdf_path,
        media_type="application/pdf",
        filename=f"{ref}_rule_trace.pdf",
    )


@router.get("/template.xlsx")
async def download_tape_template(current_user=Depends(get_current_user)):
    tpl_path = os.path.join(GLRULES_SAMPLES_DIR, "Loan_Tape_Template_MASKED.xlsx")
    if not os.path.exists(tpl_path):
        raise HTTPException(status_code=404, detail="Tape template not found")
    return FileResponse(
        path=tpl_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename="Loan_Tape_Template_MASKED.xlsx",
    )
