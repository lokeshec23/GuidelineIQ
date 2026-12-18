"""Service layer: the functions your HTTP handlers (or jobs) call. No web framework, no database.

Storage is behind `Store`. `FileStore` (folder of JSON and files) is provided for tests and local runs. In GuidelineIQ,
implement `Store` on the SQL Server database and the existing file storage. Nothing here assumes GuidelineIQ's tables.

Maker-checker (rule review): a rule moves draft -> checked -> signed_off. The user who checked must differ from the user who made the
last edit, and the user who signs off must differ from the checker. The module records who and when; it does not know about roles.
"""
import datetime
import json
import os
import uuid
from typing import Protocol

from ..extraction.pipeline import extract_registry
from ..registry_io import load_registry, save_registry, validate_registry
from ..export.repository_xlsx import build_workbook
from ..run.apply_rules import run_tape
from ..run.loan_list import write_outputs
from ..report.loan_pdf import generate_reports
from ..tape.adapter_di2_hitl import ADAPTER, poc_grouping
from ..tape.loader import load_tape

NEXT = {"draft": "checked", "checked": "signed_off"}


class Store(Protocol):
    def put_json(self, kind: str, id_: str, obj: dict) -> None: ...
    def get_json(self, kind: str, id_: str) -> dict: ...
    def path_for(self, kind: str, id_: str, name: str) -> str: ...      # a writable file path in the object's folder
    def new_id(self) -> str: ...


class FileStore:
    def __init__(self, root):
        self.root = root
        os.makedirs(root, exist_ok=True)

    def _dir(self, kind, id_):
        d = os.path.join(self.root, kind, id_)
        os.makedirs(d, exist_ok=True)
        return d

    def put_json(self, kind, id_, obj):
        with open(os.path.join(self._dir(kind, id_), "object.json"), "w", encoding="utf-8") as fh:
            json.dump(obj, fh, indent=1, default=str)

    def get_json(self, kind, id_):
        path = os.path.join(self._dir(kind, id_), "object.json")
        if not os.path.exists(path):
            raise FileNotFoundError(f"{kind} '{id_}' not found")
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)

    def path_for(self, kind, id_, name):
        return os.path.join(self._dir(kind, id_), name)

    def new_id(self):
        return uuid.uuid4().hex[:12]


def _now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


# ------------------------------------------------------------------ 1. guideline -> registry
def extract_for_guideline_version(store, llm, guideline_meta, pages, user, progress_cb=None):
    """Runs the extraction. Stores the draft registry and the rejected candidates. Returns the registry id."""
    res = extract_registry(guideline_meta, pages, llm, progress_cb=progress_cb)
    rid = store.new_id()
    for r in res.registry["rules"]:
        r["history"] = [dict(at=_now(), by=user, event="extracted", status="draft")]
    store.put_json("registry", rid, dict(registry=res.registry, rejected=res.rejected, log=res.log, created=_now(), created_by=user))
    return rid


def get_registry(store, rid):
    return store.get_json("registry", rid)["registry"]


def edit_rule(store, rid, rule_id, changes, user):
    """Maker edits a rule. Any edit sends it back to draft."""
    obj = store.get_json("registry", rid)
    rule = next(r for r in obj["registry"]["rules"] if r["id"] == rule_id)
    allowed = {"title", "human_readable", "applies_to", "threshold", "if_it_fails", "category", "machine", "not_testable_reason"}
    bad = set(changes) - allowed
    if bad:
        raise ValueError("cannot edit: %s" % sorted(bad))
    rule.update(changes)
    if "machine" in changes:
        from .. import dsl
        errs = dsl.validate_machine(rule["machine"])
        if errs:
            raise ValueError("machine form invalid: %s" % errs)
        rule["machine_text"] = dsl.machine_text(rule["machine"])
    rule["review_status"] = "draft"
    rule.setdefault("history", []).append(dict(at=_now(), by=user, event="edited", fields=sorted(changes), status="draft"))
    store.put_json("registry", rid, obj)
    return rule


def advance_rule(store, rid, rule_id, user):
    """Checker marks 'checked'; then a different person marks 'signed_off'."""
    obj = store.get_json("registry", rid)
    rule = next(r for r in obj["registry"]["rules"] if r["id"] == rule_id)
    cur = rule["review_status"]
    if cur not in NEXT:
        raise ValueError("rule %s is %s; nothing to advance" % (rule_id, cur))
    hist = rule.get("history", [])
    last_maker = next((h["by"] for h in reversed(hist) if h["event"] in ("extracted", "edited")), None)
    last_checker = next((h["by"] for h in reversed(hist) if h["status"] == "checked"), None)
    if cur == "draft" and user == last_maker:
        raise PermissionError("the checker must be a different person from the maker")
    if cur == "checked" and user in (last_checker, last_maker):
        raise PermissionError("sign-off must be by a person other than the maker and the checker")
    rule["review_status"] = NEXT[cur]
    hist.append(dict(at=_now(), by=user, event="advanced", status=NEXT[cur]))
    rule["history"] = hist
    store.put_json("registry", rid, obj)
    return rule


def delete_rule(store, rid, rule_id, user):
    """Delete a rule from a registry."""
    obj = store.get_json("registry", rid)
    rules = obj["registry"].get("rules", [])
    idx = next(i for i, r in enumerate(rules) if r["id"] == rule_id)
    deleted = rules.pop(idx)
    obj.setdefault("log", []).append(f"[{_now()}] {user} deleted rule {rule_id}")
    store.put_json("registry", rid, obj)
    return deleted


def registry_workbook(store, rids, out_name="Rule_Repository.xlsx"):
    regs = [get_registry(store, r) for r in rids]
    path = store.path_for("export", store.new_id(), out_name)
    return build_workbook(regs, path)


# ------------------------------------------------------------------ 2. tape -> run -> outputs
def run_on_tape(store, rid, tape_path, user, adapter=ADAPTER, grouping=poc_grouping):
    """tape_path must be a PII-masked workbook (the loader enforces it). Returns the run id."""
    reg = get_registry(store, rid)
    problems = validate_registry(reg)
    if problems:
        raise ValueError("registry is not valid: %s" % problems[:3])
    loans, info = load_tape(tape_path, adapter)
    res = run_tape(reg, loans, adapter, grouping=grouping, source_name=os.path.basename(tape_path))
    run_id = store.new_id()
    out = os.path.dirname(store.path_for("run", run_id, "x"))
    files = write_outputs(res, out)
    store.put_json("run", run_id, dict(registry_id=rid, tape=os.path.basename(tape_path), by=user, at=_now(), loans=len(res.loans), files=files))
    return run_id


def loan_list(store, run_id):
    path = store.get_json("run", run_id)["files"]["loan_list_json"]
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def loan_report_pdf(store, run_id, ref):
    run = store.get_json("run", run_id)
    reg = get_registry(store, run["registry_id"])
    out = os.path.dirname(store.path_for("run", run_id, "x"))
    return generate_reports(loan_list(store, run_id), reg, os.path.join(out, "loan_reports"), refs=[ref])[0]
