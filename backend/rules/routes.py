# backend/rules/routes.py
import asyncio
import io
import json
import os
import shutil
import tempfile
from typing import Dict, List, Optional

import pdfplumber
from fastapi import APIRouter, Depends, File as FastAPIFile, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from auth.dependencies import get_current_user
from glrules.api import service as glr_service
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
from sql_database import get_db
from utils.logger import setup_logger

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


def _extract_pdf_pages_from_bytes(pdf_bytes: bytes) -> List[str]:
    pages: List[str] = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for page in pdf.pages:
            pages.append(page.extract_text() or "")
    return pages


def _registry_summary(
    db_reg: GLRRegistry, email_map: Optional[Dict[str, str]] = None
) -> RegistrySummary:
    reg = json.loads(db_reg.registry_json)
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
        "registry": json.loads(db_reg.registry_json),
        "rejected": json.loads(db_reg.rejected_json) if db_reg.rejected_json else [],
        "log": json.loads(db_reg.log_json) if db_reg.log_json else [],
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

    old_obj = json.loads(base_reg.registry_json)
    new_obj = json.loads(target_reg.registry_json)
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
        await db.execute(sa_delete(GLRRunLoan))
        await db.execute(sa_delete(GLRRun))
        await db.execute(sa_delete(GLRRuleReview))
        await db.execute(sa_delete(GLRRegistry))
        await db.commit()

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

    await db.delete(db_reg)
    await db.commit()

    reg_dir = os.path.join(GLRULES_STORAGE_ROOT, "registry", rid)
    if os.path.isdir(reg_dir):
        shutil.rmtree(reg_dir, ignore_errors=True)

    logger.info(f"[GLRules] Registry {rid} deleted by {_user_identity(current_user)}")
    return {"status": "deleted", "registry_id": rid}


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
    pages: List[str] = []
    meta_id = guideline_id
    meta_name = guideline_name
    meta_version = version_label
    meta_lender = lender

    if file is not None:
        if not file.filename.lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail="Only PDF guideline files are supported for rule extraction.")
        pdf_bytes = await file.read()
        pages = _extract_pdf_pages_from_bytes(pdf_bytes)
        base_name = os.path.splitext(file.filename)[0]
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
                    if db_file:
                        pages.extend(_extract_pdf_pages_from_bytes(db_file.content))
        elif ing.gridfs_file_id:
            f_res = await db.execute(select(DBFile).where(DBFile.id == ing.gridfs_file_id))
            db_file = f_res.scalar_one_or_none()
            if db_file:
                pages.extend(_extract_pdf_pages_from_bytes(db_file.content))

        if not pages and ing.preview_data:
            # Fallback to ingested text snippets if raw PDF bytes are not stored
            for item in ing.preview_data:
                if isinstance(item, dict):
                    txt = " | ".join(f"{k}: {v}" for k, v in item.items() if v)
                    if txt:
                        pages.append(txt)
    else:
        raise HTTPException(status_code=400, detail="Provide either a PDF file upload or an ingest_id.")

    if not any(p.strip() for p in pages):
        raise HTTPException(status_code=400, detail="No readable text pages were found in the guideline.")

    # Load user LLM settings if present
    us_res = await db.execute(select(UserSettings).where(UserSettings.user_id == str(current_user.id)))
    us = us_res.scalar_one_or_none()
    user_settings = (us.settings_json or {}) if us else {}

    try:
        llm = GuidelineIQLLMClient(user_settings=user_settings)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    store = get_file_store()
    user_id = _user_identity(current_user)
    guideline_meta = {
        "id": meta_id or "GL",
        "name": meta_name or "Guideline",
        "version_label": meta_version,
        "lender": meta_lender,
    }

    try:
        rid = await asyncio.to_thread(
            glr_service.extract_for_guideline_version,
            store,
            llm,
            guideline_meta,
            pages,
            user_id,
        )
    except Exception as exc:
        logger.error(f"[GLRules] Extraction failed: {exc}")
        raise HTTPException(status_code=500, detail=f"Rule extraction failed: {exc}")

    store_obj = store.get_json("registry", rid)
    await save_registry_to_db(db, rid, store_obj, user_id)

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

    old_reg = json.loads(db_reg.registry_json)
    old_rule = next((r for r in old_reg.get("rules", []) if r["id"] == rule_id), None)
    if not old_rule:
        raise HTTPException(status_code=404, detail="Rule not found")
    old_status = old_rule.get("review_status")

    try:
        updated_rule = glr_service.edit_rule(store, rid, rule_id, changes, user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except StopIteration:
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    await db.commit()
    await record_rule_review(db, rid, rule_id, old_status, "draft", user_id, comment=f"Edited: {', '.join(sorted(changes))}")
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

    old_reg = json.loads(db_reg.registry_json)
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
    except StopIteration:
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    await db.commit()
    await record_rule_review(db, rid, rule_id, old_status, updated_rule["review_status"], user_id)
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
    except StopIteration:
        raise HTTPException(status_code=404, detail="Rule not found")

    updated_obj = store.get_json("registry", rid)
    db_reg.registry_json = json.dumps(updated_obj["registry"])
    db_reg.log_json = json.dumps(updated_obj.get("log", []))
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
    out_path = glr_service.registry_workbook(store, [rid], out_name=f"{db_reg.guideline_id}_Rule_Repository.xlsx")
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

    run_meta = store.get_json("run", run_id)
    loans = glr_service.loan_list(store, run_id)
    with open(run_meta["files"]["run_summary_json"], "r", encoding="utf-8") as f:
        summary = json.load(f)
    xlsx_path = run_meta["files"].get("loan_list_xlsx")

    reg_rules = json.loads(db_reg.registry_json).get("rules", [])
    non_signed_off = sum(1 for r in reg_rules if r.get("review_status") != "signed_off")
    summary["review_gate"] = {
        "total_rules": len(reg_rules),
        "non_signed_off_count": non_signed_off,
        "all_signed_off": non_signed_off == 0,
    }

    await save_run_to_db(db, run_id, db_reg.id, tape_filename, user_id, summary, loans, xlsx_path)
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

    if not file.filename.lower().endswith(".xlsx"):
        raise HTTPException(status_code=400, detail="Loan tape must be an .xlsx file.")

    tmp_dir = tempfile.mkdtemp(prefix="glr_tape_")
    try:
        # Preserve exact filename so loader's _MASKED check runs on the uploaded filename
        safe_name = os.path.basename(file.filename)
        tmp_path = os.path.join(tmp_dir, safe_name)
        with open(tmp_path, "wb") as f:
            f.write(await file.read())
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
            summary=json.loads(r.summary_json),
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
        "summary": json.loads(db_run.summary_json),
        "loans": json.loads(db_run.loan_list_json),
    }


@router.delete("/runs")
async def delete_all_runs(
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    run_ids = (await db.execute(select(GLRRun.id))).scalars().all()
    if run_ids:
        await db.execute(sa_delete(GLRRunLoan))
        await db.execute(sa_delete(GLRRun))
        await db.commit()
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

    await db.delete(db_run)
    await db.commit()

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
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"Could not generate PDF for {ref}: {exc}")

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
