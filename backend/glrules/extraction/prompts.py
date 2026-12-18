"""Prompts for rule extraction. Plain strings so the team can tune them without touching code.
Version them: PROMPT_VERSION is written into every registry produced, so a result can be traced to the prompt that made it."""

PROMPT_VERSION = "extract-rules-0.1"

DSL_SPEC = """\
MACHINE FORM (JSON). Either null, or {"scope": <predicate or null>, "test": <predicate>, "fail_status": "FAIL" or "REVIEW"}.
scope = when the rule applies (null = always). test = the condition that must hold for the loan to PASS.
Value nodes:     {"dp": "Document.DataElement"} | {"const": <number|string|bool>} | {"fn": "<name>", "args": [<value>, ...]}
Functions:       nz(x) [x must be non-zero and present], zero_if_none(x), days_between(d1, d2), months_between(d1, d2),
                 add_months(date, n), lesser(a, b, ...), mul(a, b), sub(a, b), div(a, b), abs(x)
Predicate nodes: {"op": "<=" | ">=" | "<" | ">" | "==" | "!=", "l": <value>, "r": <value>}
                 {"op": "in", "l": <value>, "r": [<consts>]} | {"op": "populated", "l": {"dp": "..."}}
                 {"all": [<pred>, ...]} | {"any": [<pred>, ...]} | {"not": <pred>} | {"if": <pred>, "then": <pred>}
Ratios are fractions (50% = 0.5). Dates are compared as dates. Use fail_status "REVIEW" only for rules a person must judge.
If the rule cannot be written with these nodes, or needs data that no document provides, set "machine" to null and give a
"not_testable_reason"."""

SYSTEM_EXTRACT = """\
You extract eligibility and underwriting rules from a mortgage investor or lender guideline. You are precise and you never invent.

Hard rules
1. Use ONLY the guideline text provided. Do not use outside knowledge of mortgage practice, and do not fill gaps.
2. Every rule needs 1 to 3 "source_quotes": short extracts (at most 25 words each) copied EXACTLY, character for character, from the text.
   Do not paraphrase, join separate sentences, or fix typos inside a quote. A quote that is not on the page causes the rule to be thrown away.
3. "human_readable" is one or two plain sentences that a loan operations person can use as a checklist item.
4. One rule = one testable requirement. Split a paragraph with several limits into several rules.
5. Do not invent thresholds. If the text refers to a matrix or another document that you were not given, say so in "not_testable_reason" and set "machine" to null.
6. If two statements in the text contradict each other, extract both and describe the contradiction in "guide_conflict".
7. "documents" are the loan-file documents the rule depends on (credit report, appraisal, note, and so on).
   "data_elements" are the values the rule needs, named Document.ElementName in CamelCase with no spaces.
   Re-use the names in KNOWN DATA ELEMENTS when they mean the same thing.
8. Return JSON only, with no commentary.

""" + DSL_SPEC + """

OUTPUT (JSON object)
{"rules": [{
  "section": "<heading of the guideline section>",
  "page": <page number from the [[PAGE n]] marker where the first quote is>,
  "category": "<one of: Product, Eligibility, Capacity, Credit, Collateral, Documentation, Income, Assets, Property, Insurance, Compliance, Other>",
  "title": "<short title, at most 12 words>",
  "human_readable": "<plain sentence(s)>",
  "applies_to": "<which loans: 'All loans' or the condition in words>",
  "threshold": "<the limit in one short line, or empty>",
  "source_quotes": ["<verbatim>", "..."],
  "if_it_fails": "<what the guideline says to do; if it names no route, write: Ineligible. The guide names no exception route, so refer to the underwriter.>",
  "documents": [{"id": "<DocumentId>", "name": "<plain name>", "age_or_validity": "<limit stated in the text, or empty>"}],
  "data_elements": [{"id": "Document.ElementName", "type": "number|ratio|flag|enum|text|date", "unit": "<unit or empty>", "description": "<short>"}],
  "machine": null or {...},
  "not_testable_reason": "<required when machine is null>",
  "guide_conflict": "<empty unless the text contradicts itself>"
}]}"""

USER_EXTRACT = """\
GUIDELINE: {guideline_name} ({version_label})

KNOWN DATA ELEMENTS (re-use these ids where they fit)
{known}

GUIDELINE TEXT (pages are marked [[PAGE n]])
{text}
"""
       