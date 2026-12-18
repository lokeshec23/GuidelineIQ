"""Guideline text in, registry out.

    result = extract_registry(guideline_meta, pages, llm)
    result.registry   -> glr-0.1 registry (documents, data elements, rules in human and machine form), every rule in review_status 'draft'
    result.rejected   -> candidates that were thrown away, each with a reason, for the maker to look at
    result.log        -> one line per step

`pages` is a list of page texts (index 0 = page 1). GuidelineIQ already ingests guidelines, so the normal input is the text it holds.
`pdf_pages(path)` is provided for stand-alone use and for tests.
"""
import concurrent.futures
import re
import subprocess
from dataclasses import dataclass, field

from . import prompts
from .llm import ReplayClient
from .quotes import find_quote
from .. import dsl
from ..registry_io import validate_registry

DP_ID = re.compile(r"^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$")
TYPES = {"number", "ratio", "flag", "enum", "text", "date"}


def pdf_pages(path):
    """Page texts from a PDF using pdftotext (poppler). Raises if pdftotext is missing."""
    out = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, check=True).stdout
    pages = out.split("\f")
    return pages[:-1] if pages and pages[-1].strip() == "" else pages


@dataclass
class ExtractionResult:
    registry: dict
    rejected: list = field(default_factory=list)
    log: list = field(default_factory=list)


def _chunks(pages, window, overlap):
    step = max(1, window - overlap)
    i = 0
    while i < len(pages):
        yield i + 1, pages[i:i + window]
        if i + window >= len(pages):
            break
        i += step


def _norm_key(rule):
    return re.sub(r"\W+", " ", (rule["source_quotes"][0] if rule.get("source_quotes") else rule.get("title", ""))).strip().lower()


def extract_registry(guideline, pages, llm, *, window=3, overlap=1, id_prefix=None, known_elements=None, max_workers=5):
    """guideline: dict with id, name, version_label, file, lender, effective ...  Returns ExtractionResult."""
    gid = guideline["id"]
    prefix = id_prefix or gid
    result = ExtractionResult(registry={})
    elements = {e["id"]: dict(e) for e in (known_elements or [])}
    docs = {}
    cands, seen = [], set()

    known = "\n".join(f"{e['id']} ({e.get('type') or '?'})" for e in elements.values()) or "(none yet)"
    chunk_items = []
    for start, chunk in _chunks(pages, window, overlap):
        if not any(p.strip() for p in chunk):
            result.log.append(f"pages {start}-{start + len(chunk) - 1}: skipped (empty)")
            continue
        text = "\n".join(f"[[PAGE {start + k}]]\n{p}" for k, p in enumerate(chunk))
        user = prompts.USER_EXTRACT.format(
            guideline_name=guideline["name"],
            version_label=guideline.get("version_label", ""),
            known=known,
            text=text,
        )
        chunk_items.append((start, len(chunk), user))

    def _extract_chunk(item):
        start, length, user = item
        reply = llm.complete_json(prompts.SYSTEM_EXTRACT, user)
        return start, length, reply

    if chunk_items:
        workers = 1 if isinstance(llm, ReplayClient) else max(1, min(max_workers, len(chunk_items)))
        if workers == 1:
            replies = [_extract_chunk(item) for item in chunk_items]
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as executor:
                replies = list(executor.map(_extract_chunk, chunk_items))

        for start, length, reply in replies:
            got = reply.get("rules", []) if isinstance(reply, dict) else []
            result.log.append(f"pages {start}-{start + length - 1}: {len(got)} candidate rule(s)")
            for c in got:
                c.setdefault("source_quotes", [])
                k = _norm_key(c)
                if k in seen:
                    result.log.append(f"  duplicate across windows skipped: {c.get('title')}")
                    continue
                seen.add(k)
                cands.append(c)

    rules = []
    for c in cands:
        why = None
        found = [find_quote(q, pages) for q in c["source_quotes"]]
        if not c["source_quotes"]:
            why = "no source quote"
        elif any(p is None for p in found):
            why = "quote not found word for word on any page: " + next(q for q, p in zip(c["source_quotes"], found) if p is None)[:80]
        elif not c.get("title") or not c.get("human_readable"):
            why = "missing title or plain-English text"
        if why:
            result.rejected.append(dict(candidate=c, reason=why))
            continue
        machine, nt = c.get("machine"), c.get("not_testable_reason") or ""
        errs = dsl.validate_machine(machine)
        if errs:
            nt = "Machine form rejected by the validator (%s). The rule is kept in human form only." % "; ".join(errs[:2])
            result.log.append(f"  machine form dropped for '{c['title']}': {errs[0]}")
            machine = None
        if machine is None and not nt:
            nt = "No machine form was produced and no reason was given."
        for e in c.get("data_elements", []):
            if not DP_ID.match(e.get("id", "")):
                result.log.append(f"  data element id not in Document.ElementName form, ignored: {e.get('id')}")
                continue
            cur = elements.setdefault(e["id"], dict(id=e["id"], document=e["id"].split(".")[0], name=e["id"].split(".", 1)[1],
                                                     type=e.get("type") if e.get("type") in TYPES else None, unit=e.get("unit") or None,
                                                     source_field=None, mapping_status="UNMAPPED", not_captured_codes=[], note=e.get("description", "")))
            if e.get("type") in TYPES and cur.get("type") and cur["type"] != e["type"]:
                result.log.append(f"  type clash for {e['id']}: {cur['type']} vs {e['type']} (kept {cur['type']})")
        for dd in c.get("documents", []):
            if dd.get("id"):
                d = docs.setdefault(dd["id"], dict(id=dd["id"], name=dd.get("name") or dd["id"], sections="", holds="", age_or_validity=dd.get("age_or_validity", "")))
                if dd.get("age_or_validity") and not d["age_or_validity"]:
                    d["age_or_validity"] = dd["age_or_validity"]
        read = dsl.data_points_in(machine)
        check_in = list(dict.fromkeys([e["id"] for e in c.get("data_elements", []) if DP_ID.match(e.get("id", ""))] + read))
        for x in read:   # a machine form must not read an element it did not declare
            elements.setdefault(x, dict(id=x, document=x.split(".")[0], name=x.split(".", 1)[1], type=None, unit=None, source_field=None,
                                       mapping_status="UNMAPPED", not_captured_codes=[], note="Used by a machine form, not declared by the model"))
        rules.append(dict(
            guideline=gid, section=c.get("section", ""), pages=sorted({p for p in found if p}), category=c.get("category") or "Other",
            title=c["title"].strip(), human_readable=c["human_readable"].strip(), applies_to=c.get("applies_to") or "All loans",
            check_in=check_in, threshold=c.get("threshold") or "", source_quotes=c["source_quotes"],
            if_it_fails=c.get("if_it_fails") or "Ineligible. The guide names no exception route, so refer to the underwriter.",
            testable_on_tape=machine is not None, mapping_status="UNMAPPED", not_testable_reason=nt or None,
            guide_conflict=(c.get("guide_conflict") or None), machine=machine, machine_text=dsl.machine_text(machine), review_status="draft"))
    rules.sort(key=lambda r: (r["pages"][0] if r["pages"] else 0, r["title"]))
    for i, r in enumerate(rules, start=1):
        r["id"] = f"{prefix}-{i:03d}"
    guideline = dict(guideline, extraction=dict(prompt_version=prompts.PROMPT_VERSION, pages=len(pages), window=window, overlap=overlap))
    reg = dict(schema_version="glr-0.1", guideline=guideline, documents=list(docs.values()), data_elements=list(elements.values()), rules=rules)
    errs = validate_registry(reg)
    if errs:
        result.log.append("registry validation problems: " + "; ".join(errs[:5]))
    result.registry = reg
    result.log.append(f"kept {len(rules)} rule(s), rejected {len(result.rejected)}")
    return result
