"""Writes the outputs of a run.

    write_outputs(result, outdir)  ->  loan_list.json      one dict per loan: feeds the React page (ui/) and the PDF reports
                                       run_summary.json    aggregates only
                                       Loan_List.xlsx      Loan_List sheet (one row per loan) and Rule_Detail sheet (one row per loan per rule), hyperlinked

No borrower identifiers: loans carry only the masked reference (LN-...). The masked tokens from the tape are not written anywhere.
"""
import json
import os

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink

H, HF = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1C4F8F")
FILL = {"FAIL": "F8E0DE", "REVIEW": "FBEFCF", "DATA_MISSING": "E7EAEF", "PASS": "DFF1E6", "CLEAN": "DFF1E6", "NOT_APPLICABLE": "EEF1F5"}
LINK = Font(color="1C4F8F", underline="single")


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def write_json(result, outdir):
    os.makedirs(outdir, exist_ok=True)
    p1, p2 = os.path.join(outdir, "loan_list.json"), os.path.join(outdir, "run_summary.json")
    json.dump(result.loans, open(p1, "w"), separators=(",", ":"), default=str)
    json.dump(result.summary, open(p2, "w"), indent=1, default=str)
    return p1, p2


def write_xlsx(result, path):
    loans, summ = result.loans, result.summary
    wb = openpyxl.Workbook()
    rd = wb.active
    rd.title = "README"
    g = summ["guideline"]
    for line in [("Item", "Detail"),
                 ("What", "Loan-level results of %s (%s) on the loan file %s." % (g.get("name"), g.get("version_label", ""), summ.get("source_file") or "(not recorded)")),
                 ("Loan_List", "One row per loan. Click a Loan ref to jump to its rules in Rule_Detail. Outcome: FAIL if any rule fails, else REVIEW if any needs review, else CLEAN. DATA_MISSING does not change the outcome."),
                 ("Rule_Detail", "One row per loan per rule, sorted FAIL, REVIEW, DATA_MISSING, PASS, NOT_APPLICABLE within each loan. 'Back' returns to the loan's row."),
                 ("Groups", "; ".join("%s: %d loans" % (v["name"], v["loans"]) for v in summ["groups"].values())),
                 ("Read with care", "Results show how loans fare under this guideline. They show a breach only if the loan was underwritten to this guideline."),
                 ("PII", "Masked loan references only. No names, SSNs, dates of birth, addresses or raw loan numbers.")]:
        rd.append(line)
    rd.column_dimensions["A"].width, rd.column_dimensions["B"].width = 16, 130
    for c in rd[1]:
        c.font, c.fill = H, HF
    ll, dt = wb.create_sheet("Loan_List"), wb.create_sheet("Rule_Detail")

    def head(ws, cols, widths):
        ws.append(cols)
        for i, c in enumerate(ws[1], 1):
            c.font, c.fill = H, HF
            c.alignment = Alignment(wrap_text=True, vertical="top")
            ws.column_dimensions[get_column_letter(i)].width = widths[i - 1]
        ws.freeze_panes = "B2"
        ws.auto_filter.ref = ws.dimensions
    lcols = ["Loan ref", "Group", "Outcome (Final)", "Outcome (Initial)", "FAIL", "REVIEW", "DATA_MISSING", "PASS", "N/A", "Failed rules", "Review rules", "Changed by review",
             "Filled by review", "Fields still missing", "Lien", "Product", "State", "Occupancy", "Property type", "Units", "FICO", "HCLTV %", "DTI %", "Amount / line", "Term",
             "QM designation", "Doc type", "Valuation type", "Guideline Set (file)"]
    head(ll, lcols, [13, 7, 11, 11, 6, 7, 9, 6, 5, 26, 18, 9, 9, 40, 5, 10, 6, 11, 18, 5, 6, 8, 7, 12, 6, 28, 14, 10, 34])
    dcols = ["Loan ref", "Back", "Group", "Rule", "Title", "Final", "Initial", "Changed by review", "Filled by review", "Inputs (Final)", "Reason", "Mapping", "Min confidence", "Action if FAIL / REVIEW"]
    head(dt, dcols, [13, 6, 7, 9, 36, 13, 13, 9, 9, 60, 40, 10, 9, 50])
    drow = 2
    for i, L in enumerate(loans):
        lr, first = i + 2, drow
        for R in L["rules"]:
            dt.append([L["ref"], "Back", L["group"], R["rule"], R["title"], R["f"], R["i"], "Yes" if R["chg"] else "", "Yes" if R["fill"] else "", R["inputs"], R["reason"], R["map"], R["conf"], R["action"]])
            b = dt.cell(drow, 2)
            b.hyperlink = Hyperlink(ref=b.coordinate, location=f"'Loan_List'!A{lr}", display="Back")
            b.font = LINK
            for col in (6, 7):
                c = dt.cell(drow, col)
                c.fill = PatternFill("solid", fgColor=FILL.get(c.value, "FFFFFF"))
            drow += 1
        n = L["n"]
        ll.append([L["ref"], L["group"], L["outcome"], L["outcome_i"], n["FAIL"], n["REVIEW"], n["DATA_MISSING"], n["PASS"], n["NOT_APPLICABLE"], ", ".join(L["fails"]), ", ".join(L["reviews"]),
                   L["changed"], L["filled"], ", ".join(L["missing"]), L["lien"], L["product"], L["state"], L["occ"], L["ptype"], L["units"], _num(L["fico"]), L["hcltv"], L["dti"], L["amount"],
                   _num(L["term"]), L["qm"], L["doc"], L["val"], L["guide"]])
        a = ll.cell(lr, 1)
        a.hyperlink = Hyperlink(ref=a.coordinate, location=f"'Rule_Detail'!A{first}", display=L["ref"])
        a.font = LINK
        for col in (3, 4):
            c = ll.cell(lr, col)
            c.fill = PatternFill("solid", fgColor=FILL[c.value])
        ll.cell(lr, 24).number_format = "#,##0"
    for ws in (ll, dt):
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.alignment = Alignment(vertical="top", wrap_text=c.column in ((10, 11, 14) if ws is ll else (5, 10, 11, 14)))
    wb.save(path)
    return path


def write_outputs(result, outdir):
    os.makedirs(outdir, exist_ok=True)
    j1, j2 = write_json(result, outdir)
    x = write_xlsx(result, os.path.join(outdir, "Loan_List.xlsx"))
    return dict(loan_list_json=j1, run_summary_json=j2, loan_list_xlsx=x)
