"""Rule language: a small JSON tree. See docs/04_rule_language.md.

A rule's machine form is {"scope": <predicate or null>, "test": <predicate>, "fail_status": "FAIL"|"REVIEW"}.
Values:     {"dp": "Document.DataElement"} | {"const": 5} | {"fn": "nz", "args": [values]}
Predicates: {"op": "<=", "l": value, "r": value} | {"op": "in", "l": value, "r": [consts]}
            {"op": "populated", "l": {"dp": ...}} | {"all": [preds]} | {"any": [preds]} | {"not": pred}
            {"if": pred, "then": pred}
"""
import json

COMPARE_OPS = ("<=", ">=", "<", ">", "==", "!=")
FUNCTIONS = {"nz": 1, "zero_if_none": 1, "days_between": 2, "months_between": 2, "add_months": 2, "lesser": None,
             "mul": 2, "sub": 2, "div": 2, "abs": 1}   # None = any number of arguments (at least 1)
RESULT_STATUSES = ("PASS", "FAIL", "REVIEW", "NOT_APPLICABLE", "DATA_MISSING", "NOT_TESTABLE")


# ------------------------------------------------------------------ builders
def dp(x): return {"dp": x}
def c(v): return {"const": v}
def fn(name, *args): return {"fn": name, "args": list(args)}
def cmp(op, l, r): return {"op": op, "l": l, "r": r}
def AND(*p): return {"all": list(p)}
def OR(*p): return {"any": list(p)}
def NOT(p): return {"not": p}
def IF(cond, then): return {"if": cond, "then": then}
def IN(l, vals): return {"op": "in", "l": l, "r": list(vals)}
def POPULATED(l): return {"op": "populated", "l": l}


# ------------------------------------------------------------------ helpers
def data_points_in(node, acc=None):
    """All data element ids a machine form reads, in first-seen order."""
    acc = [] if acc is None else acc
    if isinstance(node, dict):
        if "dp" in node and node["dp"] not in acc:
            acc.append(node["dp"])
        for v in node.values():
            data_points_in(v, acc)
    elif isinstance(node, list):
        for v in node:
            data_points_in(v, acc)
    return acc


def validate_value(n, path="value"):
    errs = []
    if not isinstance(n, dict):
        return [f"{path}: must be an object"]
    keys = set(n)
    if keys == {"dp"}:
        if not isinstance(n["dp"], str) or "." not in n["dp"]:
            errs.append(f"{path}: dp must look like Document.DataElement")
    elif keys == {"const"}:
        pass
    elif keys == {"fn", "args"}:
        name, args = n["fn"], n["args"]
        if name not in FUNCTIONS:
            errs.append(f"{path}: unknown function {name!r}")
        else:
            want = FUNCTIONS[name]
            if not isinstance(args, list) or (want is not None and len(args) != want) or (want is None and not args):
                errs.append(f"{path}: {name} takes {want if want is not None else 'one or more'} argument(s)")
        for i, a in enumerate(args if isinstance(args, list) else []):
            errs += validate_value(a, f"{path}.{name}[{i}]")
    else:
        errs.append(f"{path}: not a value node (keys {sorted(keys)})")
    return errs


def validate_predicate(n, path="predicate"):
    errs = []
    if not isinstance(n, dict):
        return [f"{path}: must be an object"]
    if "all" in n or "any" in n:
        k = "all" if "all" in n else "any"
        if not isinstance(n[k], list) or not n[k]:
            return [f"{path}: {k} needs a non-empty list"]
        for i, p in enumerate(n[k]):
            errs += validate_predicate(p, f"{path}.{k}[{i}]")
    elif "not" in n:
        errs += validate_predicate(n["not"], path + ".not")
    elif "if" in n:
        if "then" not in n:
            errs.append(f"{path}: if without then")
        else:
            errs += validate_predicate(n["if"], path + ".if") + validate_predicate(n["then"], path + ".then")
    elif "op" in n:
        op = n["op"]
        if op == "populated":
            if "dp" not in n.get("l", {}):
                errs.append(f"{path}: populated needs a dp on the left")
        elif op == "in":
            errs += validate_value(n.get("l", {}), path + ".l")
            if not isinstance(n.get("r"), list):
                errs.append(f"{path}: in needs a list on the right")
        elif op in COMPARE_OPS:
            errs += validate_value(n.get("l", {}), path + ".l") + validate_value(n.get("r", {}), path + ".r")
        else:
            errs.append(f"{path}: unknown operator {op!r}")
    else:
        errs.append(f"{path}: not a predicate (keys {sorted(n)})")
    return errs


def validate_machine(m):
    """Returns a list of problems; empty list = valid. None is valid (a rule that cannot be tested)."""
    if m is None:
        return []
    errs = []
    if not isinstance(m, dict) or "test" not in m:
        return ["machine form needs a 'test'"]
    if m.get("scope") is not None:
        errs += validate_predicate(m["scope"], "scope")
    errs += validate_predicate(m["test"], "test")
    if m.get("fail_status", "FAIL") not in ("FAIL", "REVIEW"):
        errs.append("fail_status must be FAIL or REVIEW")
    return errs


# ------------------------------------------------------------------ text form (for the human-readable view of the machine rule)
def _v(n):
    if "dp" in n: return n["dp"]
    if "const" in n: return json.dumps(n["const"])
    return "%s(%s)" % (n["fn"], ", ".join(_v(a) for a in n["args"]))


def to_text(n):
    if n is None:
        return "(always)"
    if "all" in n: return "(" + " AND ".join(to_text(p) for p in n["all"]) + ")"
    if "any" in n: return "(" + " OR ".join(to_text(p) for p in n["any"]) + ")"
    if "not" in n: return "NOT " + to_text(n["not"])
    if "if" in n: return "IF %s THEN %s" % (to_text(n["if"]), to_text(n["then"]))
    op = n["op"]
    if op == "populated": return "%s is populated" % _v(n["l"])
    if op == "in": return "%s in %s" % (_v(n["l"]), json.dumps(n["r"]))
    return "%s %s %s" % (_v(n["l"]), op, _v(n["r"]))


def machine_text(m):
    if m is None:
        return None
    return {"scope": to_text(m.get("scope")), "test": to_text(m["test"]), "fail_status": m.get("fail_status", "FAIL")}
