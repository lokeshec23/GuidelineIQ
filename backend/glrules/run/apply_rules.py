"""Apply a registry's machine rules to a loaded tape.

    result = run_tape(registry, loans, ADAPTER)
    result.loans     -> loan list (one dict per loan; schema in schemas/loan_list.schema.json); feeds the React page and the PDF reports
    result.results   -> one row per loan per rule (Final and Initial status, inputs, reason, confidence)
    result.summary   -> aggregates only: per-rule counts, group counts, mapping table, data-quality notes. No loan-level data.

Every rule is run on the Final values and on the Initial values. 'Changed by review' = both decided and different.
'Filled by review' = Initial was DATA_MISSING and Final was decided.
"""
import collections
import datetime
import re
from dataclasses import dataclass

from .. import dsl
from ..engine import Loan, Missing, evaluate

DECIDED = ("PASS", "FAIL", "REVIEW")
ORDER = ("FAIL", "REVIEW", "DATA_MISSING", "PASS", "NOT_APPLICABLE")
RANK = {"VERIFIED": 0, "INFERRED": 1, "NONE": 2, "UNMAPPED": 2, "UNKNOWN": 2}


@dataclass
class RunResult:
    loans: list
    results: list
    summary: dict


def _used_value(v):
    return v.date() if isinstance(v, datetime.datetime) else v


def default_grouping(final_row, fv):
    return "A", "A. All loans"


def run_tape(registry, tape_loans, adapter, *, grouping=default_grouping, ref_prefix="LN-HITL", source_name=""):
    rules = [r for r in registry["rules"]]
    exec_rules = [r for r in rules if r.get("machine")]
    map_by = adapter.MAP_BY

    def mapping_of(rule):
        used = set()
        for d in dsl.data_points_in(rule["machine"]):
            used.add(d)
            used.update(adapter.DERIVED_INPUTS.get(d, []))
        used = [u for u in used if u in map_by]
        if not used:
            return "n/a"
        return ["VERIFIED", "INFERRED", "NONE"][max(RANK[map_by[u][2]] for u in used)]

    def source_cols(dpids):
        cols = []
        for d in dpids:
            for x in [d] + adapter.DERIVED_INPUTS.get(d, []):
                for c_ in (map_by.get(x, (None, []))[1]):
                    if c_ not in cols:
                        cols.append(c_)
        return cols

    def minconf(conf_row, dpids):
        vals = [conf_row.get(c_) for c_ in source_cols(dpids)]
        vals = [v for v in vals if isinstance(v, (int, float)) and not isinstance(v, bool)]
        return min(vals) if vals else None

    lender_kw = ((registry["guideline"].get("lender") or "").split() or [""])[0].lower()   # marks loans sold by the guideline's own lender
    results, loans_out, group_names = [], [], {}
    for i, t in enumerate(tape_loans, start=1):
        ref = "%s-%03d" % (ref_prefix, i)
        fr = t["final"]
        letter, full = grouping(fr, None)
        group_names[letter] = full
        fv, iv = adapter.dp_values(t["final"]), adapter.dp_values(t["initial"])
        rows = []
        for rule in exec_rules:
            sf, used, why = evaluate(rule, Loan(fv, adapter.DERIVED))
            si, _, _ = evaluate(rule, Loan(iv, adapter.DERIVED))
            shown = "; ".join("%s=%s" % (u, _used_value(fv.get(u))) for u in used)
            rows.append(dict(loan_ref=ref, group=letter, rule_id=rule["id"], rule=rule["title"], status_final=sf, status_initial=si,
                             changed_by_review=(sf != si and sf in DECIDED and si in DECIDED), filled_by_review=(si == "DATA_MISSING" and sf in DECIDED),
                             inputs_final=shown, reason=why, mapping=mapping_of(rule),
                             min_conf=minconf(t["conf"], used) if sf in ("FAIL", "REVIEW") else None,
                             action=rule["if_it_fails"] if sf in ("FAIL", "REVIEW") else ""))
        results += rows
        fin = collections.Counter(r["status_final"] for r in rows)
        ini = collections.Counter(r["status_initial"] for r in rows)
        out = lambda c: "FAIL" if c["FAIL"] else "REVIEW" if c["REVIEW"] else "CLEAN"
        miss = sorted({m.strip() for r in rows if r["status_final"] == "DATA_MISSING" for m in re.findall(r"missing: ([^;|]+)", r["reason"] or "") for m in m.split(",")})
        L = dict(ref=ref, group=letter, group_full=full, guide=re.sub(r"\s+", " ", str(fr.get("Guideline Set") or "")).strip() or "(blank)",
                 ams_seller="Yes" if lender_kw and lender_kw in str(fr.get("Seller Name") or "").lower() else "")   # key name kept from the POC
        L.update(adapter.facts(fv))
        L.update(outcome=out(fin), outcome_i=out(ini), n={k: fin[k] for k in ORDER}, ni={k: ini[k] for k in ORDER},
                 fails=[r["rule_id"] for r in rows if r["status_final"] == "FAIL"], reviews=[r["rule_id"] for r in rows if r["status_final"] == "REVIEW"],
                 changed=sum(1 for r in rows if r["changed_by_review"]), filled=sum(1 for r in rows if r["filled_by_review"]), missing=miss,
                 rules=sorted([dict(rule=r["rule_id"], title=r["rule"], f=r["status_final"], i=r["status_initial"], chg=r["changed_by_review"], fill=r["filled_by_review"],
                                    inputs=r["inputs_final"], reason=r["reason"], map=r["mapping"], conf=r["min_conf"], action=r["action"]) for r in rows],
                              key=lambda x: (ORDER.index(x["f"]), x["rule"])))
        loans_out.append(L)
    loans_out.sort(key=lambda L: (L["group"], {"FAIL": 0, "REVIEW": 1, "CLEAN": 2}[L["outcome"]], -L["n"]["FAIL"], L["ref"]))

    def cnt(fn_, key="status_final"):
        c = collections.Counter(r[key] for r in results if fn_(r))
        return {s: c[s] for s in ORDER}
    per_rule = []
    for rule in rules:
        row = dict(rule_id=rule["id"], title=rule["title"], category=rule["category"], executable=bool(rule.get("machine")),
                   mapping=mapping_of(rule) if rule.get("machine") else "n/a", not_testable_reason=rule.get("not_testable_reason") or "")
        if rule.get("machine"):
            row["final"] = cnt(lambda r, rid=rule["id"]: r["rule_id"] == rid)
            row["initial"] = cnt(lambda r, rid=rule["id"]: r["rule_id"] == rid, "status_initial")
            row["changed_by_review"] = sum(1 for r in results if r["rule_id"] == rule["id"] and r["changed_by_review"])
            row["filled_by_review"] = sum(1 for r in results if r["rule_id"] == rule["id"] and r["filled_by_review"])
        per_rule.append(row)
    groups = {}
    for g, full in sorted(group_names.items()):
        Lg = [L for L in loans_out if L["group"] == g]
        groups[g] = dict(name=full, loans=len(Lg), any_fail=sum(1 for L in Lg if L["n"]["FAIL"]), any_review=sum(1 for L in Lg if L["n"]["REVIEW"]),
                         clean=sum(1 for L in Lg if not L["n"]["FAIL"] and not L["n"]["REVIEW"]), data_missing_checks=sum(L["n"]["DATA_MISSING"] for L in Lg))
    summary = dict(generated=datetime.datetime.now().isoformat(timespec="seconds"), guideline=registry["guideline"], source_file=source_name, loans=len(loans_out),
                   rules_total=len(rules), rules_executable=len(exec_rules), groups=groups, rules=per_rule,
                   mapping=[dict(data_point=m[0], source_columns=m[1], status=m[2], note=m[4]) for m in adapter.MAP],
                   pii="Built from a PII-masked file only. No loan identifiers, tokens or per-loan values in this summary.")
    return RunResult(loans_out, results, summary)
