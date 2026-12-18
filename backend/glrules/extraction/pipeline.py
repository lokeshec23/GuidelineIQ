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
from .llm import LLMError, ReplayClient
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
    quotes = rule.get("source_quotes") if isinstance(rule.get("source_quotes"), list) else []
    first_quote = next((q for q in quotes if isinstance(q, str) and q.strip()), "")
    title = rule.get("title") if isinstance(rule.get("title"), str) else ""
    return re.sub(r"\W+", " ", (first_quote or title)).strip().lower()


def extract_registry(
    guideline,
    pages,
    llm,
    *,
    window=3,
    overlap=1,
    id_prefix=None,
    known_elements=None,
    max_workers=5,
    progress_cb=None,
):
    """guideline: dict with id, name, version_label, file, lender, effective ...  Returns ExtractionResult."""
    def _emit(pct, message, **meta):
        if progress_cb is not None:
            progress_cb(pct, message, **meta)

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
        try:
            reply = llm.complete_json(prompts.SYSTEM_EXTRACT, user)
        except LLMError:
            raise
        except Exception as exc:
            raise LLMError(f"Extraction failed on pages {start}-{start + length - 1}: {exc}") from exc
        if not isinstance(reply, dict):
            raise LLMError(f"Invalid model response on pages {start}-{start + length - 1}: expected JSON object.")
        if "rules" in reply and reply["rules"] is not None and not isinstance(reply["rules"], list):
            raise LLMError(f"Invalid model response on pages {start}-{start + length - 1}: 'rules' must be a list.")
        return start, length, reply

    total_chunks = len(chunk_items)
    total_pages = len(pages)
    candidates_found = 0

    if chunk_items:
        _emit(
            15,
            f"Analyzing {total_chunks} page window(s) across {total_pages} page(s)...",
            phase="extracting",
            completed_chunks=0,
            total_chunks=total_chunks,
            total_pages=total_pages,
            candidates_found=0,
        )
        workers = 1 if isinstance(llm, ReplayClient) else max(1, min(max_workers, total_chunks))
        replies = [None] * total_chunks
        completed = 0

        if workers == 1:
            for idx, item in enumerate(chunk_items):
                res_item = _extract_chunk(item)
                replies[idx] = res_item
                completed += 1
                got_cnt = len(res_item[2].get("rules") or []) if isinstance(res_item[2], dict) else 0
                candidates_found += got_cnt
                pct = 15 + round((completed / total_chunks) * 70)
                start_pg, win_len, _ = res_item
                _emit(
                    pct,
                    f"Extracted window {completed} of {total_chunks} (pages {start_pg}-{start_pg + win_len - 1})",
                    phase="extracting",
                    completed_chunks=completed,
                    total_chunks=total_chunks,
                    total_pages=total_pages,
                    candidates_found=candidates_found,
                )
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as executor:
                future_to_idx = {executor.submit(_extract_chunk, item): idx for idx, item in enumerate(chunk_items)}
                try:
                    for future in concurrent.futures.as_completed(future_to_idx):
                        idx = future_to_idx[future]
                        res_item = future.result()
                        replies[idx] = res_item
                        completed += 1
                        got_cnt = len(res_item[2].get("rules") or []) if isinstance(res_item[2], dict) else 0
                        candidates_found += got_cnt
                        pct = 15 + round((completed / total_chunks) * 70)
                        start_pg, win_len, _ = res_item
                        _emit(
                            pct,
                            f"Extracted window {completed} of {total_chunks} (pages {start_pg}-{start_pg + win_len - 1})",
                            phase="extracting",
                            completed_chunks=completed,
                            total_chunks=total_chunks,
                            total_pages=total_pages,
                            candidates_found=candidates_found,
                        )
                except Exception:
                    for pending in future_to_idx:
                        pending.cancel()
                    raise

        for start, length, reply in replies:
            got = (reply.get("rules") or []) if isinstance(reply, dict) else []
            result.log.append(f"pages {start}-{start + length - 1}: {len(got)} candidate rule(s)")
            for c in got:
                if not isinstance(c, dict):
                    result.rejected.append(dict(candidate={"raw": c}, reason="malformed candidate rule (not a JSON object)"))
                    continue
                raw_quotes = c.get("source_quotes")
                if isinstance(raw_quotes, str):
                    c["source_quotes"] = [raw_quotes] if raw_quotes.strip() else []
                elif isinstance(raw_quotes, list):
                    c["source_quotes"] = [q for q in raw_quotes if isinstance(q, str) and q.strip()]
                else:
                    c["source_quotes"] = []
                k = _norm_key(c)
                if k and k in seen:
                    result.log.append(f"  duplicate across windows skipped: {c.get('title')}")
                    continue
                if k:
                    seen.add(k)
                cands.append(c)
    else:
        _emit(
            85,
            "No non-empty guideline pages found to analyze.",
            phase="extracting",
            completed_chunks=0,
            total_chunks=0,
            total_pages=total_pages,
            candidates_found=0,
        )

    _emit(
        86,
        f"Verifying {len(cands)} candidate rule(s) against source quotes & DSL...",
        phase="validating",
        completed_chunks=total_chunks,
        total_chunks=total_chunks,
        total_pages=total_pages,
        candidates_found=len(cands),
    )

    rules = []
    val_step = max(1, len(cands) // 4) if cands else 1
    for c_idx, c in enumerate(cands, start=1):
        if c_idx % val_step == 0 or c_idx == len(cands):
            val_pct = 86 + round((c_idx / len(cands)) * 6)
            _emit(
                val_pct,
                f"Validated {c_idx} of {len(cands)} candidate rule(s)...",
                phase="validating",
                completed_chunks=total_chunks,
                total_chunks=total_chunks,
                total_pages=total_pages,
                candidates_found=len(cands),
            )
        title = c.get("title") if isinstance(c.get("title"), str) else ""
        human_readable = c.get("human_readable") if isinstance(c.get("human_readable"), str) else ""
        why = None
        found = [find_quote(q, pages) for q in c["source_quotes"]]
        if not c["source_quotes"]:
            why = "no source quote"
        elif any(p is None for p in found):
            why = "quote not found word for word on any page: " + next(q for q, p in zip(c["source_quotes"], found) if p is None)[:80]
        elif not title.strip() or not human_readable.strip():
            why = "missing title or plain-English text"
        if why:
            result.rejected.append(dict(candidate=c, reason=why))
            continue
        machine, nt = c.get("machine"), (c.get("not_testable_reason") if isinstance(c.get("not_testable_reason"), str) else "") or ""
        errs = dsl.validate_machine(machine)
        if errs:
            nt = "Machine form rejected by the validator (%s). The rule is kept in human form only." % "; ".join(errs[:2])
            result.log.append(f"  machine form dropped for '{title}': {errs[0]}")
            machine = None
        if machine is None and not nt:
            nt = "No machine form was produced and no reason was given."
        raw_elements = c.get("data_elements") if isinstance(c.get("data_elements"), list) else []
        valid_element_ids = []
        for e in raw_elements:
            if not isinstance(e, dict):
                continue
            eid = e.get("id") if isinstance(e.get("id"), str) else ""
            if not DP_ID.match(eid):
                result.log.append(f"  data element id not in Document.ElementName form, ignored: {e.get('id')}")
                continue
            valid_element_ids.append(eid)
            cur = elements.setdefault(eid, dict(id=eid, document=eid.split(".")[0], name=eid.split(".", 1)[1],
                                                type=e.get("type") if e.get("type") in TYPES else None, unit=e.get("unit") or None,
                                                source_field=None, mapping_status="UNMAPPED", not_captured_codes=[], note=e.get("description") or ""))
            if e.get("type") in TYPES and cur.get("type") and cur["type"] != e.get("type"):
                result.log.append(f"  type clash for {eid}: {cur['type']} vs {e['type']} (kept {cur['type']})")
        raw_docs = c.get("documents") if isinstance(c.get("documents"), list) else []
        for dd in raw_docs:
            if isinstance(dd, dict) and isinstance(dd.get("id"), str) and dd.get("id").strip():
                did = dd["id"].strip()
                d = docs.setdefault(did, dict(id=did, name=dd.get("name") or did, sections="", holds="", age_or_validity=dd.get("age_or_validity") or ""))
                if dd.get("age_or_validity") and not d["age_or_validity"]:
                    d["age_or_validity"] = dd["age_or_validity"]
        read = dsl.data_points_in(machine)
        check_in = list(dict.fromkeys(valid_element_ids + read))
        for x in read:   # a machine form must not read an element it did not declare
            elements.setdefault(x, dict(id=x, document=x.split(".")[0], name=x.split(".", 1)[1], type=None, unit=None, source_field=None,
                                       mapping_status="UNMAPPED", not_captured_codes=[], note="Used by a machine form, not declared by the model"))
        rules.append(dict(
            guideline=gid, section=(c.get("section") if isinstance(c.get("section"), str) else "") or "",
            pages=sorted({p for p in found if p}),
            category=(c.get("category") if isinstance(c.get("category"), str) and c.get("category").strip() else None) or "Other",
            title=title.strip(), human_readable=human_readable.strip(),
            applies_to=(c.get("applies_to") if isinstance(c.get("applies_to"), str) and c.get("applies_to").strip() else None) or "All loans",
            check_in=check_in, threshold=(c.get("threshold") if isinstance(c.get("threshold"), str) else "") or "",
            source_quotes=c["source_quotes"],
            if_it_fails=(c.get("if_it_fails") if isinstance(c.get("if_it_fails"), str) and c.get("if_it_fails").strip() else None) or "Ineligible. The guide names no exception route, so refer to the underwriter.",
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
    _emit(
        94,
        f"Verified {len(rules)} rule(s) ({len(result.rejected)} rejected).",
        phase="saving",
        completed_chunks=total_chunks,
        total_chunks=total_chunks,
        total_pages=total_pages,
        candidates_found=len(cands),
        rules_kept=len(rules),
        rules_rejected=len(result.rejected),
    )
    return result
