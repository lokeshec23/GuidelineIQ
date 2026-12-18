"""Loan rule trace report: one PDF per loan, from a rules run. Ported from the POC (loan_report.py) and made guideline-neutral.

    from glrules.report.loan_pdf import generate_reports
    paths = generate_reports(loan_list, registry, outdir, refs=None)      # refs=None -> every loan

Inputs hold no borrower identifiers: the loan list (masked LN-... references) and the registry (rules, quotes, pages).
The report refuses to write if a mask token (LOAN-, PERSON-, EMPLOYER-, MASK- followed by hex) appears in any text.
Needs reportlab.
"""
import datetime, html, os, re

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)

TOKEN = re.compile(r"(LOAN|PERSON|EMPLOYER|MASK)-[0-9A-Fa-f]{4,}")
CONFIG = {"footer_name": "", "ltv_label": "HCLTV, recomputed", "include_machine_form": False, "eyebrow": "GUIDELINEIQ RULES MODULE",
          "group_text": {}, "author": "GuidelineIQ rules module"}

INK, BODY, LINE, BLUE = "#14213D", "#4A5568", "#D5DCE6", "#1F5FAA"
ST = {  # status: (text, background, label)
    "PASS": ("#175B38", "#DDF1E5", "PASS"), "FAIL": ("#8E241F", "#F8E0DE", "FAIL"),
    "REVIEW": ("#6B4700", "#FBEFCF", "REVIEW"), "DATA_MISSING": ("#3F4A5A", "#E6EAF0", "DATA MISSING"),
    "NOT_APPLICABLE": ("#3F4A5A", "#EEF1F5", "NOT APPLICABLE")}
ORDER = ["FAIL", "REVIEW", "DATA_MISSING", "PASS", "NOT_APPLICABLE"]
MEANING = {
    "PASS": "The loan data meets the rule's test.",
    "FAIL": "The loan data does not meet the rule's test. Follow the action stated for the rule.",
    "REVIEW": "The rule needs a human judgement the data cannot settle.",
    "DATA_MISSING": "A value the rule needs is blank or not captured, so the rule was not decided. It does not change the outcome.",
    "NOT_APPLICABLE": "The rule's scope does not cover this loan."}


def esc(t):
    return html.escape(str(t), quote=False)


def check_clean(t):
    if TOKEN.search(str(t)):
        raise SystemExit("Refusing to write: a masked token appeared in report text. Tokens must stay out of reports.")
    return t


def asc(t):  # Helvetica (WinAnsi) safe text
    return (str(t).replace("→", " to ").replace("≥", ">=").replace("≤", "<=")
            .replace("‑", "-").replace(" ", " "))


S = {
    "body": ParagraphStyle("body", fontName="Helvetica", fontSize=9.3, leading=12.8, textColor=colors.HexColor(INK)),
    "small": ParagraphStyle("small", fontName="Helvetica", fontSize=8.2, leading=11, textColor=colors.HexColor(BODY)),
    "lab": ParagraphStyle("lab", fontName="Helvetica-Bold", fontSize=7.6, leading=10, textColor=colors.HexColor(BODY)),
    "h1": ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=colors.HexColor(INK)),
    "h2": ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=colors.HexColor(INK), spaceBefore=7, spaceAfter=3),
    "h3": ParagraphStyle("h3", fontName="Helvetica-Bold", fontSize=10.4, leading=13.5, textColor=colors.HexColor(INK)),
    "eyebrow": ParagraphStyle("eyebrow", fontName="Helvetica-Bold", fontSize=8, leading=11, textColor=colors.HexColor(BLUE)),
    "quote": ParagraphStyle("quote", fontName="Helvetica-Oblique", fontSize=9, leading=12.3, textColor=colors.HexColor(INK)),
    "mono": ParagraphStyle("mono", fontName="Courier", fontSize=8.1, leading=10.6, textColor=colors.HexColor(INK)),
    "cell": ParagraphStyle("cell", fontName="Helvetica", fontSize=8.6, leading=11.2, textColor=colors.HexColor(INK)),
    "bul": ParagraphStyle("bul", fontName="Helvetica", fontSize=9.4, leading=13, textColor=colors.HexColor(INK), leftIndent=12, bulletIndent=2, spaceAfter=2),
}


def P(text, style="body", raw=False):
    t = asc(check_clean(text))
    return Paragraph(t if raw else esc(t), S[style])


def pill(status):
    fg, bg, lab = ST[status]
    return f'<font color="{fg}"><b>{lab}</b></font>'


def money(v):
    try:
        return "${:,.0f}".format(float(v))
    except (TypeError, ValueError):
        return "not captured"


def val(v, suffix=""):
    return "not captured" if v in (None, "", "None") else f"{v}{suffix}"


def pct(v):
    return "not captured" if v in (None, "") else f"{float(v):.1f}%"


def parse_inputs(s):
    out = []
    for part in [p.strip() for p in str(s or "").split(";") if p.strip()]:
        k, _, v = part.partition("=")
        out.append((k.strip(), v.strip()))
    return out



def report_name(L, guideline):
    """<Guideline>_<Lien>_<LoanRef>.pdf  (the guideline tested, not the loan's own lender; masked ref only)"""
    lien = {"1": "1stLien", "2": "2ndLien"}.get(str(L.get("lien")), "LienUnknown")
    tok = re.sub(r"[^A-Za-z0-9]+", "", guideline.get("short") or guideline.get("id") or "Guideline")
    return f"{tok}_{lien}_{L['ref']}.pdf"


def explain(rule, status, inp):
    """A plain sentence on why a rule passed or failed, built from the rule's own threshold and the values used.
    Rule-specific wording can be added here (the POC had hand-written sentences for four AmeriSave rules)."""
    if status not in ("PASS", "FAIL") or not inp:
        return None
    used = "; ".join(f"{k} = {v if v != '' else 'blank'}" for k, v in inp)
    thr = rule.get("threshold") or rule.get("human_readable") or ""
    return f"Test: {thr}. Values used: {used}. The values {'meet' if status == 'PASS' else 'do not meet'} the test, so the rule {'passes' if status == 'PASS' else 'fails'}."


def narrative(L, guideline):
    ref, n = L["ref"], L["n"]
    total = sum(n.values())
    occ = (L.get("occ") or "").lower()
    ptype = re.sub(r"\bpud\b", "PUD", (L.get("ptype") or "property of unknown type").lower())
    product = (L.get("product") or "")
    product = product if product.upper() == "HELOC" else product.lower()
    lien = {"1": "first lien", "2": "second lien"}.get(str(L.get("lien")), "loan with an unknown lien position")
    p1 = (f"{ref} is a {product + ' ' if product else ''}{lien} of {money(L.get('amount'))} secured by a {ptype}"
          f"{' (' + str(L['units']) + ' unit' + ('s' if str(L['units']) != '1' else '') + ')' if L.get('units') else ''}"
          f" in {val(L.get('state'))}, with {occ + ' occupancy' if occ else 'occupancy not captured'}. "
          f"The borrower's credit score is {val(L.get('fico'))}, the combined loan-to-value ({CONFIG['ltv_label']}) is {pct(L.get('hcltv'))}, "
          f"and the debt-to-income ratio is {pct(L.get('dti'))}. The term field reads {val(L.get('term'))}, QM status is {val(L.get('qm'))}, "
          f"documentation type is {val(L.get('doc'))} and valuation type is {val(L.get('val'))}.")
    own = L.get("guide") or ""
    own = "" if own.strip().lower() in ("(blank)", "blank", "none") else own
    g = guideline
    p2 = (f"The loan was tested against {g.get('name', '')}, version {g.get('version_label', 'not recorded')}, {g.get('pages', '?')} pages, issued by {g.get('lender', '')}. "
          + (g.get("scope_sentence") or "") + " "
          + (f"The loan's own file names the guideline set '{own}'. " if own else "The loan's own file does not name a guideline set. ")
          + (CONFIG["group_text"].get(L.get("group"), "") + " ")
          + "The report shows how well the loan fits this guideline, not whether it breached a commitment unless the loan was underwritten to it. "
          + (g.get("supplement") or ""))
    changed = (f" Human review changed the overall outcome from {L['outcome_i']} on the Initial values to {L['outcome']} on the Final values."
               if L["outcome"] != L["outcome_i"] else "")
    p3 = (f"Outcome on Final values: {L['outcome']}. Of {total} rules recorded for this loan, {n.get('PASS', 0)} passed, {n.get('FAIL', 0)} failed, "
          f"{n.get('REVIEW', 0)} need review, {n.get('DATA_MISSING', 0)} could not be decided for missing data and {n.get('NOT_APPLICABLE', 0)} do not apply.{changed} "
          f"The outcome is FAIL if any rule fails, otherwise REVIEW if any rule needs review, otherwise CLEAN. Missing data does not change the outcome.")
    return p1.strip(), p2.strip(), p3


def findings(L):
    out = []
    for r in L["rules"]:
        if r["f"] == "FAIL":
            out.append(f"{r['rule']} failed: {r['title']}. Data: {r['inputs'] or 'none recorded'}.")
    for r in L["rules"]:
        if r["f"] == "REVIEW":
            out.append(f"{r['rule']} needs review: {r['title']}.")
    if not any(r["f"] in ("FAIL", "REVIEW") for r in L["rules"]):
        out.append("No rule failed and none needs review on the Final values.")
    chg = [r for r in L["rules"] if r["chg"]]
    if chg:
        out.append("Human review changed " + str(len(chg)) + " rule result(s): " + "; ".join(f"{r['rule']} {ST[r['i']][2]} to {ST[r['f']][2]}" for r in chg) + ".")
    if L.get("filled"):
        out.append(f"Human review filled in {L['filled']} check(s) that were undecided on the Initial values.")
    if L.get("missing"):
        out.append("Data points not captured, so some rules could not be decided: " + ", ".join(L["missing"]) + ".")
    term, own = str(L.get("term") or ""), str(L.get("guide") or "")
    if term.isdigit() and int(term) <= 40 and re.search(rf"\b{term}\s*Year", own, re.I):
        out.append(f"INFERRED: the term field reads {term}, and the loan's own guideline set name mentions '{term} Year'. "
                   f"The value may be years entered in a months field. Confirm with the review team.")
    try:
        d = float(L.get("dti"))
        if d == 0:
            out.append("INFERRED: the DTI is zero, which usually means not captured rather than a real zero.")
        elif d > 100:
            out.append("INFERRED: the DTI is above 100%, which suggests a data entry problem. Confirm with the review team.")
    except (TypeError, ValueError):
        out.append("The DTI is not captured.")
    out += list(L.get("notes") or [])
    return out


def rule_block(r, reg, mapping):
    rule = reg.get(r["rule"], {})
    status = r["f"]
    fg, bg, lab = ST[status]
    head = f'<b>{r["rule"]}</b>  {esc(asc(r["title"]))}'
    sub = f'Final: {pill(status)}   Initial: {pill(r["i"])}' + ("   <i>changed by human review</i>" if r["chg"] else "") + (
        "   <i>filled in by human review</i>" if r["fill"] else "")
    hdr = Table([[Paragraph(head, S["h3"]), Paragraph(sub, S["cell"])]], colWidths=[4.0 * inch, 3.1 * inch])
    hdr.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(bg)), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                             ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                             ("LINEBEFORE", (0, 0), (0, 0), 4, colors.HexColor(fg))]))
    # 1 guideline
    qs, pg = rule.get("source_quotes") or [], rule.get("pages") or []
    g_cells = []
    for i, q in enumerate(qs[:4]):
        g_cells.append(P(f'"{q}"' + (f"  (page {pg[i]})" if i < len(pg) else ""), "quote"))
    g_cells.append(P(f"Guide section: {rule.get('section', 'not recorded')}. Guideline: {CONFIG.get("_foot", "")}.", "small"))
    if rule.get("guide_conflict"):
        g_cells.append(P("Known conflict inside the guide: " + rule["guide_conflict"], "small"))
    # 2 rule
    mt = rule.get("machine_text") or {}
    r_cells = [P(rule.get("human_readable", r["title"]))]
    if rule.get("applies_to"):
        r_cells.append(P("Applies to: " + rule["applies_to"], "small"))
    if CONFIG["include_machine_form"]:   # off by default: the plain-English rule is what the reader needs
        r_cells.append(P("Machine form. Applies when: " + str(mt.get("scope", "")) + ". Passes when: " + str(mt.get("test", "")), "mono"))
    r_cells.append(P(f"Mapping of the data to the guide: {r['map']}.", "small"))
    # 3 data
    inp = parse_inputs(r["inputs"])
    if inp:
        rows = [[P("Data point (Final value used)", "lab"), P("Value", "lab")]] + [[P(k, "cell"), P(v if v != "" else "blank", "cell")] for k, v in inp]
        t = Table(rows, colWidths=[3.0 * inch, 1.9 * inch])
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor(LINE)), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
        d_cells = [t]
    else:
        d_cells = [P("No value reached the rule." + (f" {r['reason']}." if r["reason"] else ""))]
    extra = []
    if r["conf"] not in (None, ""):
        extra.append(f"Confidence score on the Initial extraction: {r['conf']}.")
    if extra:
        d_cells.append(P(" ".join(extra), "small"))
    # 4 explanation
    e = explain(rule or {"id": r["rule"]}, status, inp) if status in ("PASS", "FAIL") else None
    e_cells = [P(e or MEANING[status])]
    if status in ("DATA_MISSING", "REVIEW", "NOT_APPLICABLE") and r["reason"]:
        e_cells.append(P("Recorded reason: " + r["reason"], "small"))
    if r["chg"]:
        e_cells.append(P(f"Initial result was {ST[r['i']][2]}, Final result is {ST[r['f']][2]}. Human review changed this result.", "small"))
    if status == "FAIL" and r["action"]:
        e_cells.append(P("Action: " + r["action"], "small"))
    rows = [[P("1  GUIDELINE SAID", "lab"), g_cells], [P("2  RULE CREATED", "lab"), r_cells],
            [P("3  DATA THAT WENT THROUGH", "lab"), d_cells], [P("4  RESULT AND WHY", "lab"), e_cells]]
    body = Table(rows, colWidths=[1.25 * inch, 5.85 * inch])
    body.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -2), 0.4, colors.HexColor(LINE)),
                              ("LEFTPADDING", (0, 0), (-1, -1), 6), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                              ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor(LINE))]))
    return [hdr, body, Spacer(1, 9)]



def counts_table(L):
    head = [P("", "lab")] + [Paragraph(f'<font color="{ST[s][0]}"><b>{ST[s][2]}</b></font>', S["cell"]) for s in ORDER]
    ri = [P("Initial values", "cell")] + [P(str(L["ni"].get(s, 0)), "cell") for s in ORDER]
    rf = [P("<b>Final values</b>", "cell", raw=True)] + [P(str(L["n"].get(s, 0)), "cell") for s in ORDER]
    t = Table([head, ri, rf], colWidths=[1.3 * inch] + [1.16 * inch] * 5)
    st = [("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor(LINE)), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]
    for i, s in enumerate(ORDER, 1):
        st.append(("BACKGROUND", (i, 0), (i, 0), colors.HexColor(ST[s][1])))
    t.setStyle(TableStyle(st))
    return t


def facts_table(L):
    rows = [("Lien", {"1": "First lien", "2": "Second lien"}.get(str(L.get("lien")), "Unknown")), ("Product", val(L.get("product"))),
            ("State", val(L.get("state"))), ("Occupancy", val(L.get("occ"))), ("Property", f"{val(L.get('ptype'))}, units {val(L.get('units'))}"),
            ("Loan amount", money(L.get("amount"))), ("Term field", val(L.get("term"))), ("Credit score", val(L.get("fico"))),
            (CONFIG["ltv_label"], pct(L.get("hcltv"))), ("DTI", pct(L.get("dti"))), ("QM status", val(L.get("qm"))),
            ("Documentation", val(L.get("doc"))), ("Valuation type", val(L.get("val")))]
    half = (len(rows) + 1) // 2
    cells = []
    for i in range(half):
        a, b = rows[i], rows[i + half] if i + half < len(rows) else ("", "")
        cells.append([P(a[0], "lab"), P(a[1], "cell"), P(b[0], "lab"), P(b[1], "cell")])
    t = Table(cells, colWidths=[0.95 * inch, 2.6 * inch, 0.95 * inch, 2.6 * inch])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor(LINE)), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3), ("LEFTPADDING", (0, 0), (-1, -1), 2)]))
    return t



def build(L, reg, guideline, outdir):
    ref = L["ref"]
    path = os.path.join(outdir, report_name(L, guideline))
    today = datetime.date.today().isoformat()
    foot = CONFIG["footer_name"] or guideline.get("short") or guideline.get("name", "")
    CONFIG["_foot"] = foot

    def page(c, d):
        c.saveState()
        c.setFont("Helvetica", 7.6)
        c.setFillColor(colors.HexColor(BODY))
        c.drawString(0.7 * inch, 0.45 * inch, f"{ref} | Rule trace report | Guideline: {foot} | Masked reference only, no borrower identifiers")
        c.drawRightString(letter[0] - 0.7 * inch, 0.45 * inch, f"Page {d.page}")
        c.restoreState()

    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=0.7 * inch, rightMargin=0.7 * inch, topMargin=0.5 * inch, bottomMargin=0.75 * inch,
                            title=f"{ref} rule trace report", author=CONFIG["author"])
    p1, p2, p3 = narrative(L, guideline)
    fl = [P(CONFIG["eyebrow"], "eyebrow"), Spacer(1, 3), P(f"Loan rule trace report: {ref}", "h1"), Spacer(1, 4)]
    outcome_lab = {"CLEAN": ("#175B38", "#DDF1E5"), "REVIEW": ("#6B4700", "#FBEFCF"), "FAIL": ("#8E241F", "#F8E0DE")}.get(L["outcome"], ("#3F4A5A", "#E6EAF0"))
    ob = Table([[Paragraph(f'<font color="{outcome_lab[0]}"><b>Outcome on Final values: {esc(L["outcome"])}</b></font>   '
                           f'<font color="{BODY}">Initial values: {esc(L["outcome_i"])}  |  Generated {today}</font>', S["body"])]], colWidths=[7.1 * inch])
    ob.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(outcome_lab[1])), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                            ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    fl += [ob, Spacer(1, 6), P("About this loan", "h2"), P(p1), Spacer(1, 5), P("Guideline used", "h2"), P(p2), Spacer(1, 5),
           P("Result", "h2"), P(p3), Spacer(1, 6), counts_table(L), Spacer(1, 2)]
    fl += [P("What drove the result", "h2")]
    for f_ in findings(L):
        fl.append(Paragraph(esc(asc(check_clean(f_))), S["bul"], bulletText="\u2022"))
    fl.append(PageBreak())
    fl += [P("Detailed results", "h1"), Spacer(1, 4)]
    fl += [P("How to read the detail pages. Each rule shows four things: what the guideline said (a short quote with its page), the rule that was created from it, "
             "the data that went through the rule, and why the result came out as it did. Values are Final values after human review, unless a line says otherwise. "
             "Mapping labels: VERIFIED means the data field was decoded from the client's code tables; INFERRED means it is a reasoned judgement to confirm. "
             "Quotes are short extracts from a document that may be proprietary, kept only for traceability.", "small"), Spacer(1, 6)]
    fl += [P("Loan data as recorded", "h2"), facts_table(L)]
    by = {s: [r for r in L["rules"] if r["f"] == s] for s in ORDER}
    for s in ORDER:
        if not by[s]:
            continue
        head = [P(f"{ST[s][2]}: {len(by[s])} rule(s)", "h2"), P(MEANING[s], "small"), Spacer(1, 4)]
        for k, r in enumerate(sorted(by[s], key=lambda x: x["rule"])):
            blk = rule_block(r, reg, {})
            fl.append(KeepTogether(head + blk) if k == 0 else KeepTogether(blk))
    done = {r["rule"] for r in L["rules"]}
    rest = [x for x in sorted(reg.values(), key=lambda x: x["id"]) if x["id"] not in done]
    fl += [P(f"Guideline rules with no result for this loan: {len(rest)}", "h2"),
           P("The registry has " + str(len(reg)) + " rules. The rules below have no recorded result for this loan: some are manual-review rules the loan data cannot test.", "small"), Spacer(1, 4)]
    rows = [[P("Rule", "lab"), P("Title", "lab"), P("Why there is no result", "lab")]]
    for x in rest:
        why = x.get("not_testable_reason") or ("Machine-testable rule, but no result was recorded for this loan (UNKNOWN)." if x.get("machine") else "Manual rule.")
        rows.append([P(x["id"], "cell"), P(x["title"], "cell"), P(why, "cell")])
    t = Table(rows, colWidths=[0.7 * inch, 3.0 * inch, 3.4 * inch], repeatRows=1)
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor(LINE)), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    fl.append(t)
    doc.build(fl, onFirstPage=page, onLaterPages=page)
    return path


def generate_reports(loan_list, registry, outdir, refs=None, **config):
    """loan_list: list of loan dicts (glrules.run.loan_list schema). registry: registry dict. Returns the list of PDF paths."""
    CONFIG.update(config)
    reg = {r["id"]: r for r in registry["rules"]}
    by_ref = {l["ref"]: l for l in loan_list}
    refs = sorted(by_ref) if refs is None else refs
    unknown = [r for r in refs if r not in by_ref]
    if unknown:
        raise ValueError("unknown loan reference(s): %s" % unknown)
    os.makedirs(outdir, exist_ok=True)
    return [build(by_ref[r], reg, registry["guideline"], outdir) for r in refs]
