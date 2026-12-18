# backend/rules/store_adapter.py
import json
import os
from typing import Any, Dict, List, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from glrules.api.service import FileStore
from rules.models import GLRRegistry, GLRRuleReview, GLRRun, GLRRunLoan
from utils.logger import setup_logger

logger = setup_logger(__name__)

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLRULES_STORAGE_ROOT = os.path.join(BACKEND_DIR, "results", "glrules")
GLRULES_SAMPLES_DIR = os.path.join(BACKEND_DIR, "glrules_samples")
GLRULES_SEED_DIR = os.path.join(BACKEND_DIR, "glrules_seed")


def get_file_store() -> FileStore:
    return FileStore(GLRULES_STORAGE_ROOT)


def sync_registry_to_filestore(db_reg: GLRRegistry) -> FileStore:
    """Ensure the registry JSON exists in FileStore so glrules.api.service can operate on it."""
    store = get_file_store()
    reg_obj = json.loads(db_reg.registry_json)
    rejected = json.loads(db_reg.rejected_json) if db_reg.rejected_json else []
    log = json.loads(db_reg.log_json) if db_reg.log_json else []
    store.put_json(
        "registry",
        db_reg.id,
        {
            "registry": reg_obj,
            "rejected": rejected,
            "log": log,
            "created": db_reg.created_at.isoformat() if db_reg.created_at else None,
            "created_by": db_reg.created_by,
        },
    )
    return store


def sync_run_to_filestore(db_run: GLRRun, db_reg: GLRRegistry) -> FileStore:
    """Ensure both registry and run metadata/files exist in FileStore for PDF/Excel generation."""
    store = sync_registry_to_filestore(db_reg)
    run_dir = os.path.dirname(store.path_for("run", db_run.id, "x"))
    os.makedirs(run_dir, exist_ok=True)
    loan_list_path = os.path.join(run_dir, "loan_list.json")
    summary_path = os.path.join(run_dir, "run_summary.json")
    if not os.path.exists(loan_list_path):
        with open(loan_list_path, "w", encoding="utf-8") as f:
            f.write(db_run.loan_list_json)
    if not os.path.exists(summary_path):
        with open(summary_path, "w", encoding="utf-8") as f:
            f.write(db_run.summary_json)
    store.put_json(
        "run",
        db_run.id,
        {
            "registry_id": db_run.registry_id,
            "tape": db_run.tape_filename,
            "by": db_run.started_by,
            "at": db_run.started_at.isoformat() if db_run.started_at else None,
            "files": {
                "loan_list_json": loan_list_path,
                "run_summary_json": summary_path,
                "loan_list_xlsx": db_run.loan_list_xlsx_path,
            },
        },
    )
    return store


async def save_registry_to_db(
    db: AsyncSession,
    rid: str,
    store_obj: Dict[str, Any],
    created_by: str,
) -> GLRRegistry:
    reg = store_obj["registry"]
    g = reg.get("guideline", {})
    db_reg = GLRRegistry(
        id=rid,
        guideline_id=g.get("id", rid),
        guideline_name=g.get("name", rid),
        version_label=g.get("version_label", ""),
        lender=g.get("lender", ""),
        prompt_version=(g.get("extraction") or {}).get("prompt_version", ""),
        registry_json=json.dumps(reg),
        rejected_json=json.dumps(store_obj.get("rejected", [])),
        log_json=json.dumps(store_obj.get("log", [])),
        created_by=created_by,
    )
    db.add(db_reg)
    await db.commit()
    await db.refresh(db_reg)
    return db_reg


async def record_rule_review(
    db: AsyncSession,
    registry_id: str,
    rule_id: str,
    from_status: Optional[str],
    to_status: str,
    changed_by: str,
    comment: Optional[str] = None,
) -> None:
    review = GLRRuleReview(
        registry_id=registry_id,
        rule_id=rule_id,
        from_status=from_status,
        to_status=to_status,
        changed_by=changed_by,
        comment=comment,
    )
    db.add(review)
    await db.commit()


async def save_run_to_db(
    db: AsyncSession,
    run_id: str,
    registry_id: str,
    tape_filename: str,
    started_by: str,
    summary: Dict[str, Any],
    loans: List[Dict[str, Any]],
    xlsx_path: Optional[str],
) -> GLRRun:
    db_run = GLRRun(
        id=run_id,
        registry_id=registry_id,
        tape_filename=tape_filename,
        started_by=started_by,
        status="completed",
        summary_json=json.dumps(summary, default=str),
        loan_list_json=json.dumps(loans, default=str),
        loan_list_xlsx_path=xlsx_path,
    )
    db.add(db_run)

    for loan in loans:
        counts = loan.get("counts", {})
        db_loan = GLRRunLoan(
            run_id=run_id,
            loan_ref=loan.get("ref", "UNKNOWN"),
            outcome=loan.get("outcome", "CLEAN"),
            fail_count=int(counts.get("FAIL", 0)),
            review_count=int(counts.get("REVIEW", 0)),
            pass_count=int(counts.get("PASS", 0)),
            data_missing_count=int(counts.get("DATA_MISSING", 0)),
            detail_json=json.dumps(loan, default=str),
        )
        db.add(db_loan)

    await db.commit()
    await db.refresh(db_run)
    return db_run
