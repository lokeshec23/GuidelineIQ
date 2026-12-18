"""Rule engine: deterministic, no model calls, no dependencies.

Statuses
  PASS            the rule applies and the test holds
  FAIL            the rule applies and the test does not hold
  REVIEW          the rule applies, the test does not hold, and the rule is marked fail_status = REVIEW (a person decides)
  NOT_APPLICABLE  the rule's scope does not cover this loan
  DATA_MISSING    a needed value is blank or a 'not captured' code, so the rule cannot be decided
  NOT_TESTABLE    registry-only rule with no machine form (set on the rule, not per loan)
"""


class Missing(Exception):
    """A value a rule needs is blank, not captured, or cannot be computed."""


def to_number(v):
    if isinstance(v, bool) or isinstance(v, (int, float)):
        return v
    if isinstance(v, str):
        t = v.strip().replace(",", "")
        if t == "":
            return None
        try:
            return float(t) if "." in t else int(t)
        except ValueError:
            return v.strip()
    return v


class Loan:
    """Values for one loan and one version (Initial or Final), keyed by data element id.
    `derived` maps a data element id to a function(loan) that computes it from other data elements."""

    def __init__(self, values, derived=None):
        self.values = values
        self.derived = derived or {}
        self.used = []          # leaf data elements read, for the audit trail

    def get(self, dpid):
        if dpid in self.derived:
            return self.derived[dpid](self)
        v = self.values.get(dpid)
        if v is None:
            raise Missing(dpid)
        if hasattr(v, "date") and callable(v.date):      # datetime -> date
            v = v.date()
        if dpid not in self.used:
            self.used.append(dpid)
        return v

    def get_optional(self, dpid):
        try:
            return self.get(dpid)
        except Missing:
            return None


def _val(node, loan):
    if "dp" in node:
        return loan.get(node["dp"])
    if "const" in node:
        return node["const"]
    f, a = node["fn"], node["args"]
    if f == "zero_if_none":
        try:
            return _val(a[0], loan)
        except Missing:
            return 0
    x = [_val(n, loan) for n in a]
    if f == "nz":
        if x[0] in (None, 0):
            raise Missing("zero or blank")
        return x[0]
    if f == "days_between":
        return (x[1] - x[0]).days
    if f == "months_between":
        d1, d2 = x[0], x[1]
        return (d2.year - d1.year) * 12 + (d2.month - d1.month) - (1 if d2.day < d1.day else 0)
    if f == "add_months":   # add_months(date, n): same day n months later, clamped to month end
        import calendar
        d, n = x[0], int(x[1])
        m = d.month - 1 + n
        y, m = d.year + m // 12, m % 12 + 1
        return d.replace(year=y, month=m, day=min(d.day, calendar.monthrange(y, m)[1]))
    if f == "lesser":
        return min(x)
    if f == "mul":
        return x[0] * x[1]
    if f == "sub":
        return x[0] - x[1]
    if f == "div":
        if x[1] in (0, None):
            raise Missing("divide by zero")
        return x[0] / x[1]
    if f == "abs":
        return abs(x[0])
    raise ValueError("unknown fn " + f)


def _pred(node, loan):
    if "all" in node:
        missing = None
        for p in node["all"]:
            try:
                if not _pred(p, loan):
                    return False
            except Missing as m:
                missing = m
        if missing:
            raise missing
        return True
    if "any" in node:
        missing = None
        for p in node["any"]:
            try:
                if _pred(p, loan):
                    return True
            except Missing as m:
                missing = m
        if missing:
            raise missing
        return False
    if "not" in node:
        return not _pred(node["not"], loan)
    if "if" in node:
        return _pred(node["then"], loan) if _pred(node["if"], loan) else True
    op = node["op"]
    if op == "populated":
        return loan.get_optional(node["l"]["dp"]) is not None
    l = _val(node["l"], loan)
    if op == "in":
        return l in node["r"]
    r = _val(node["r"], loan)
    return {"<=": l <= r, ">=": l >= r, "<": l < r, ">": l > r, "==": l == r, "!=": l != r}[op]


def evaluate(rule, loan):
    """rule: a registry rule dict with 'machine'. Returns (status, used_data_elements, reason)."""
    m = rule.get("machine")
    if m is None:
        return "NOT_TESTABLE", [], rule.get("not_testable_reason") or ""
    loan.used = []
    try:
        if m.get("scope") is not None and not _pred(m["scope"], loan):
            return "NOT_APPLICABLE", list(loan.used), ""
    except Missing as e:
        return "DATA_MISSING", list(loan.used), "applicability unknown, missing: " + str(e)
    except (TypeError, ValueError, AttributeError, KeyError) as e:
        return "REVIEW", list(loan.used), f"Could not evaluate applicability automatically ({e})"
    try:
        ok = _pred(m["test"], loan)
    except Missing as e:
        return "DATA_MISSING", list(loan.used), "missing: " + str(e)
    except (TypeError, ValueError, AttributeError, KeyError) as e:
        return "REVIEW", list(loan.used), f"Could not evaluate test automatically ({e})"
    if ok:
        return "PASS", list(loan.used), ""
    return m.get("fail_status", "FAIL"), list(loan.used), ""
