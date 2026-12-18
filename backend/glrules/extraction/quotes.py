"""Verbatim quote check. A rule is kept only if every source quote appears word for word on a page of the guideline.
This is the control that stops a model from inventing guideline text."""
import re

_PUNCT = {"\u00a0": " ", "\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-"}


def norm(t):
    for a, b in _PUNCT.items():
        t = t.replace(a, b)
    t = re.sub(r"[\u2022\u25cf\u25cb\u25a0\u25ba]", " ", t)
    return re.sub(r"\s+", " ", t).strip().lower()


def find_quote(quote, pages):
    """pages: list of page texts (index 0 = page 1). Returns the 1-based page number holding the quote, or None."""
    q = norm(quote)
    if not q:
        return None
    for i, p in enumerate(pages, start=1):
        if q in norm(p):
            return i
    return None


def verify_rule_quotes(rule, pages):
    """Returns (ok, pages_found, missing_quotes)."""
    found, missing = [], []
    for q in rule.get("source_quotes") or []:
        pg = find_quote(q, pages)
        (found if pg else missing).append(pg if pg else q)
    return (not missing and bool(found)), found, missing
