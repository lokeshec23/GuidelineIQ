"""Registry file: load, save, validate, compare. One registry = one guideline version.

{"schema_version": "glr-0.1", "guideline": {...}, "documents": [...], "data_elements": [...], "rules": [...]}
Field-by-field description: docs/03_data_model.md and schemas/registry.schema.json
"""
import json
from . import dsl

RULE_REQUIRED = ("id", "section", "pages", "category", "title", "human_readable", "applies_to", "check_in",
                 "source_quotes", "if_it_fails", "machine")
REVIEW_STATES = ("draft", "checked", "signed_off", "poc_unreviewed")


def load_registry(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def save_registry(reg, path):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(reg, fh, indent=1, ensure_ascii=False, default=str)


def validate_registry(reg):
    """Returns a list of problems. Empty list = valid."""
    errs = []
    if reg.get("schema_version") != "glr-0.1":
        errs.append("schema_version must be glr-0.1")
    ids, dp_ids = set(), {d["id"] for d in reg.get("data_elements", [])}
    doc_ids = {d["id"] for d in reg.get("documents", [])}
    for r in reg.get("rules", []):
        rid = r.get("id", "?")
        for k in RULE_REQUIRED:
            if k not in r:
                errs.append(f"{rid}: missing {k}")
        if rid in ids:
            errs.append(f"{rid}: duplicate rule id")
        ids.add(rid)
        if not r.get("source_quotes"):
            errs.append(f"{rid}: a rule needs at least one source quote")
        if r.get("review_status") not in REVIEW_STATES:
            errs.append(f"{rid}: review_status must be one of {REVIEW_STATES}")
        errs += [f"{rid}: {e}" for e in dsl.validate_machine(r.get("machine"))]
        for x in dsl.data_points_in(r.get("machine")):
            if x not in dp_ids:
                errs.append(f"{rid}: machine form reads {x}, which is not in data_elements")
        if r.get("machine") is None and not r.get("not_testable_reason"):
            errs.append(f"{rid}: a rule with no machine form needs a not_testable_reason")
    for d in reg.get("data_elements", []):
        if d.get("document") and doc_ids and d["document"] not in doc_ids:
            pass   # a data element may name a document the guideline does not list; reported by the exporter, not an error
    return errs


def diff_registries(old, new):
    """Compare two versions of one guideline. Rules are matched on their first source quote, then on title.
    Returns {"unchanged": [...], "changed": [(old_id, new_id, fields)], "removed": [old ids], "added": [new ids]}."""
    key_quote = lambda r: (r["source_quotes"][0].strip().lower() if r.get("source_quotes") else None)
    old_by_q = {key_quote(r): r for r in old["rules"] if key_quote(r)}
    old_by_t = {r["title"].strip().lower(): r for r in old["rules"]}
    used, out = set(), {"unchanged": [], "changed": [], "removed": [], "added": []}
    compare = ("human_readable", "threshold", "applies_to", "machine", "source_quotes", "if_it_fails")
    for n in new["rules"]:
        o = old_by_q.get(key_quote(n)) or old_by_t.get(n["title"].strip().lower())
        if o is None or o["id"] in used:
            out["added"].append(n["id"]); continue
        used.add(o["id"])
        fields = [f for f in compare if o.get(f) != n.get(f)]
        (out["changed"].append((o["id"], n["id"], fields)) if fields else out["unchanged"].append((o["id"], n["id"])))
    out["removed"] = [r["id"] for r in old["rules"] if r["id"] not in used]
    return out
