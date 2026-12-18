"""Builds the loan tape template and a synthetic sample tape (Excel), and the field dictionary (CSV).

SYNTHETIC: every value in the sample is invented for testing. It is not derived from any real loan. Loan ids look like SMP-0001.

    python -m glrules.tape.template out_dir          writes
        Sample_Loan_Tape_MASKED.xlsx     16 invented loans (Initial, Confidence, Final rows) that exercise PASS, FAIL, DATA_MISSING and review changes
        Loan_Tape_Template_MASKED.xlsx   headers and instructions only, no loans
        field_dictionary.csv             one row per tape column
The workbook name contains _MASKED and the file has a PII_Mask_Log sheet, because the loader refuses anything else.
"""
import csv
import datetime as dt
import os
import random
import sys

import openpyxl
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .adapter_di2_hitl import ADAPTER, MAP

NAVY = PatternFill("solid", fgColor="1F3864")
ID_COLS = ["Loan Number", "JPM Loan ID", "Value Type"]

# column -> (value type, allowed values / meaning, example). Code meanings are the client's (export map Appendices) as recorded in the POC.
FD = {
    "Loan Number": ("text", "Masked loan token. One value per loan, the same on its three rows.", "SMP-0001"),
    "JPM Loan ID": ("text", "Masked second identifier. Same on the three rows.", "SMP-J0001"),
    "Guideline Set": ("text", "Guideline set the loan cites on the file. Used only to place the loan in a group.", "Sample Lender HELOAN Platinum"),
    "Seller Name": ("text", "Seller on the file. Used only to mark loans sold by the guideline's own lender.", "Sample Seller A"),
    "Orign Combined LTV": ("ratio", "Combined LTV as recorded on the file (fraction, 0.80 = 80%). Used only to compare with the recomputed HCLTV.", 0.667),
    "Orign Date": ("date", "Origination date. Treated as the note date (INFERRED).", "2026-09-15"),
    "Lien Position": ("code", "1 = first lien, 2 = second lien, 99 = unknown (read as missing).", 2),
    "Orign Loan Prin Bal": ("number", "Original principal balance, USD.", 100000),
    "HELOC Limit": ("number", "HELOC credit limit, USD. 0 or blank on closed-end loans.", 0),
    "Is Heloc": ("flag", "0 = closed-end, 1 = HELOC.", 0),
    "HELOC Orign Draw Term": ("number", "Draw period in months. 0 on closed-end loans.", 0),
    "Orign Maturity Term": ("number", "Term in months.", 240),
    "ARM Flag": ("flag", "0 = fixed (read as amortization code 1), 1 = ARM (code 2).", 0),
    "Orign Mortgage Rate": ("ratio", "Note rate as a fraction (0.0875 = 8.75%).", 0.0875),
    "Balloon Flag": ("flag", "0 / 1.", 0),
    "IO Flag at Orign": ("flag", "Interest-only at origination: 0 / 1.", 0),
    "Buydown Flag": ("flag", "0 / 1.", 0),
    "Shared Appreciation Flag": ("flag", "0 / 1.", 0),
    "TILA Status at Orign": ("code", "Appendix U: 1 and 5 = QM safe harbor APOR; 4 and 6 = QM higher priced APOR; 7 = Non-QM lender documented; 2, 3, 8, 9 other.", 1),
    "Occupancy": ("code", "Appendix D: 1 = owner occupied, 2 = second home, 3 = investment. Other values are read as missing.", 1),
    "Loan Purpose": ("code", "Appendix A purpose code, shown as on the file.", 3),
    "Back DTI at Orign": ("ratio", "Back-end DTI as a fraction (0.38 = 38%). 0 is read as not captured.", 0.38),
    "Number of Borrowers": ("number", "Count.", 1),
    "Primary Borrower Residency Status": ("code", "Appendix R: 1 = US citizen, 2 = permanent non-US citizen, 3 = non-permanent non-US citizen, 4 = foreign national.", 1),
    "Borrower Type": ("text", "Natural Person, Trust, LLC, Corporation, Partnership.", "Natural Person"),
    "Doc Type": ("text", "FULL - 2 Year, FULL - 1 Year, FULL - Retirement Income, or other wording as on the file.", "FULL - 2 Year"),
    "Orign Combined FICO Score": ("number", "Loan qualifying (combined) score. 0 or blank = not captured.", 740),
    "Orign Co-Borrower FICO Score": ("number", "Blank if none.", None),
    "Orign Co-Borrower 2 FICO Score": ("number", "Blank if none.", None),
    "Orign Primary Borrower FICO Score": ("number", "Primary borrower's own score.", 745),
    "Orign FICO Date": ("date", "Score date. Treated as the credit report date (INFERRED).", "2026-08-20"),
    "BK Discharge Date": ("date", "Bankruptcy discharge date; blank if none.", None),
    "AUS Underwrite Flag": ("flag", "1 = an AUS was used (read as approve/eligible, INFERRED); 0 = manual underwriting.", 1),
    "Orign Property Val Type": ("code", "Appendix E: 3 = full appraisal family, 5 = exterior only, 7 = AVM, 9 = desk review, 17 = waiver, 18 = hybrid; 99 = missing.", 3),
    "Orign Property Val Date": ("date", "Valuation effective date (INFERRED).", "2026-08-25"),
    "Orign Property Val": ("number", "Property value, USD.", 450000),
    "Property Type": ("code", "Appendix C: 1 = single family detached, 7 = PUD, 3 = condo low rise, 4 = condo high rise, 13/14/15 = two/three/four family, 12 = one-family attached.", 1),
    "Units": ("number", "Number of units.", 1),
    "Property State": ("text", "Two-letter state.", "OH"),
    "Senior Loan Prin Bal": ("number", "Balance of the senior lien on a second lien, USD.", 200000),
    "Junior Loan Prin Bal at Orign": ("number", "Balance of a junior lien on a first lien, USD. Blank if none.", None),
    "Flood Zone Designation": ("text", "FEMA flood zone as on the file.", "X"),
    "Flood Coverage Amount": ("number", "Flood insurance coverage, USD. 0 or blank = none.", 0),
}
for c_ in ADAPTER.required_columns:
    assert c_ in FD, "field dictionary is missing " + c_


def columns():
    cols = [c_ for c_ in ["Loan Number", "JPM Loan ID"]]
    cols.append("Value Type")
    cols += [c_ for c_ in ADAPTER.required_columns if c_ not in ("Loan Number", "JPM Loan ID")]
    return cols


def field_rows():
    uses = {}
    status = {}
    for m in MAP:
        for c_ in m[1]:
            uses.setdefault(c_, []).append(m[0])
            status[c_] = min([status.get(c_, "NONE"), m[2]], key=["VERIFIED", "INFERRED", "NONE"].index) if c_ in status else m[2]
    rows = []
    for c_ in columns():
        if c_ == "Value Type":
            rows.append([c_, "Initial Value | Confidence Score | Final Value", "text", "Each loan has exactly three rows, one of each. Initial = as extracted; Confidence = extraction confidence 0 to 1 per field; Final = after human review and derivations.", "Final Value", "", "", "Yes"])
            continue
        kind, meaning, ex = FD[c_]
        rows.append([c_, ", ".join(uses.get(c_, [])) or "(grouping / comparison only)", kind, meaning, "" if ex is None else ex, status.get(c_, ""), "", "Yes"])
    return rows


FIELD_HEAD = ["Tape column", "Data elements it feeds", "Value type", "Allowed values / meaning", "Example", "Mapping status", "Note", "Required"]


def _header(ws, cols):
    ws.append(cols)
    for i, c_ in enumerate(ws[1], 1):
        c_.font, c_.fill = Font(bold=True, color="FFFFFF"), NAVY
        c_.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[get_column_letter(i)].width = 22
    ws.freeze_panes = "D2"


def _readme(wb, synthetic):
    ws = wb.create_sheet("README", 0)
    lines = [
        ("What this is", "A loan tape in the layout the rules module reads. " + ("THE VALUES ARE INVENTED (SYNTHETIC) FOR TESTING. They do not come from any real loan." if synthetic else "Header row and instructions only. Add your masked loans on the Tape sheet.")),
        ("Layout", "Sheet 'Tape': one header row. Every loan has THREE rows: Value Type = Initial Value, Confidence Score, Final Value. Columns 'Loan Number' and 'JPM Loan ID' hold masked tokens and must be identical on the three rows."),
        ("Rules read", "Final Value and Initial Value rows. Confidence Score rows give the extraction confidence (0 to 1) shown beside a failed rule."),
        ("Codes", "Several columns hold the client's numeric codes (occupancy, lien, valuation type, TILA status). See the Field_Dictionary sheet. Blank = not captured. 0 in a score or DTI column is read as not captured."),
        ("PII", "Do NOT upload an unmasked file. Run the PII mask tool first. The loader refuses a file whose name lacks _MASKED, that has no PII_Mask_Log sheet, whose headers look like personal data, or whose cells hold SSN-shaped or e-mail-shaped values."),
        ("Not in this layout", "Names, SSN, date of birth, addresses, e-mail and phone are not columns of this layout. If your source has them, drop or mask them before the file reaches this module."),
        ("Extending", "The columns here are the ones the AmeriSave v2.8 rule set reads (43 columns). Another guideline may read other fields: add columns, add rows to the adapter MAP, and add rows to the Field_Dictionary. See docs/05_tape_template_and_adapter.md."),
    ]
    ws.append(["Item", "Detail"])
    for l in lines:
        ws.append(list(l))
    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 130
    for c_ in ws[1]:
        c_.font, c_.fill = Font(bold=True, color="FFFFFF"), NAVY
    for row in ws.iter_rows(min_row=2):
        for c_ in row:
            c_.alignment = Alignment(wrap_text=True, vertical="top")


def _dict_and_log(wb, synthetic):
    fd = wb.create_sheet("Field_Dictionary")
    fd.append(FIELD_HEAD)
    for r in field_rows():
        fd.append(r)
    for i, w in enumerate([34, 52, 11, 90, 16, 13, 20, 9], 1):
        fd.column_dimensions[get_column_letter(i)].width = w
    for c_ in fd[1]:
        c_.font, c_.fill = Font(bold=True, color="FFFFFF"), NAVY
    for row in fd.iter_rows(min_row=2):
        for c_ in row:
            c_.alignment = Alignment(wrap_text=True, vertical="top")
    fd.freeze_panes = "B2"
    lg = wb.create_sheet("PII_Mask_Log")
    lg.append(["Item", "Detail"])
    lg.append(["Status", "SYNTHETIC SAMPLE. No personal data was ever present, so nothing was masked." if synthetic else "TEMPLATE. Replace this sheet with the log written by the PII mask tool when you add real loans."])
    lg.append(["Why this sheet exists", "The loader requires a PII_Mask_Log sheet as the marker that a file went through the mask tool."])
    lg.column_dimensions["A"].width = 24
    lg.column_dimensions["B"].width = 120


def _synthetic_loans(n, seed):
    rnd = random.Random(seed)
    base = dict(
        **{"Guideline Set": "Sample Lender HELOAN Platinum", "Seller Name": "Sample Seller A", "Orign Combined LTV": 0.667, "Orign Date": dt.datetime(2026, 9, 15),
           "Lien Position": 2, "Orign Loan Prin Bal": 100000, "HELOC Limit": 0, "Is Heloc": 0, "HELOC Orign Draw Term": 0, "Orign Maturity Term": 240, "ARM Flag": 0,
           "Orign Mortgage Rate": 0.0875, "Balloon Flag": 0, "IO Flag at Orign": 0, "Buydown Flag": 0, "Shared Appreciation Flag": 0, "TILA Status at Orign": 1, "Occupancy": 1,
           "Loan Purpose": 3, "Back DTI at Orign": 0.38, "Number of Borrowers": 1, "Primary Borrower Residency Status": 1, "Borrower Type": "Natural Person", "Doc Type": "FULL - 2 Year",
           "Orign Combined FICO Score": 740, "Orign Co-Borrower FICO Score": None, "Orign Co-Borrower 2 FICO Score": None, "Orign Primary Borrower FICO Score": 745,
           "Orign FICO Date": dt.datetime(2026, 8, 20), "BK Discharge Date": None, "AUS Underwrite Flag": 1, "Orign Property Val Type": 3, "Orign Property Val Date": dt.datetime(2026, 8, 25),
           "Orign Property Val": 450000, "Property Type": 1, "Units": 1, "Property State": "OH", "Senior Loan Prin Bal": 200000, "Junior Loan Prin Bal at Orign": None,
           "Flood Zone Designation": "X", "Flood Coverage Amount": 0})
    # (label, final overrides, initial overrides)
    V = [("clean", {}, {}),
         ("clean, other state", {"Property State": "FL", "Orign Combined FICO Score": 765, "Orign Primary Borrower FICO Score": 765}, {}),
         ("high DTI", {"Back DTI at Orign": 0.52}, {}),
         ("low score and high HCLTV", {"Orign Combined FICO Score": 640, "Orign Primary Borrower FICO Score": 640, "Senior Loan Prin Bal": 300000, "Orign Combined LTV": 0.889}, {}),
         ("first lien", {"Lien Position": 1, "Senior Loan Prin Bal": None, "Orign Combined LTV": 0.222}, {}),
         ("HELOC with draw period", {"Is Heloc": 1, "HELOC Limit": 100000, "HELOC Orign Draw Term": 120}, {}),
         ("ineligible state", {"Property State": "NY"}, {}),
         ("term not offered", {"Orign Maturity Term": 150}, {}),
         ("filled in by review", {}, {"Orign Combined FICO Score": None, "Orign Primary Borrower FICO Score": None, "Back DTI at Orign": None}),
         ("changed by review", {}, {"Back DTI at Orign": 0.55}),
         ("LLC borrower", {"Borrower Type": "LLC"}, {}),
         ("missing valuation date", {"Orign Property Val Date": None}, {"Orign Property Val Date": None}),
         ("very high HCLTV", {"Senior Loan Prin Bal": 330000, "Orign Combined LTV": 0.955}, {}),
         ("investment, small loan", {"Occupancy": 3, "Orign Loan Prin Bal": 20000, "Orign Combined LTV": 0.489}, {}),
         ("full appraisal 4.5 months old (needs review)", {"Orign Property Val Date": dt.datetime(2026, 4, 30)}, {}),
         ("cites another lender's CES guide", {"Guideline Set": "Other Lender CES Guide"}, {})]
    loans = []
    for i in range(n):
        label, fo, io = V[i % len(V)]
        fin = dict(base)
        fin.update(fo)
        ini = dict(fin)
        ini.update(io)
        if i % 3 == 0:                      # vary dates a little so the sample is not 14 identical rows
            fin["Orign Date"] = fin["Orign Date"] + dt.timedelta(days=rnd.randint(0, 20))
            ini["Orign Date"] = fin["Orign Date"]
        conf = {k: (round(rnd.uniform(0.55, 0.99), 2) if isinstance(v, (int, float)) and not isinstance(v, bool) else None) for k, v in fin.items()}
        loans.append((label, "SMP-%04d" % (i + 1), "SMP-J%04d" % (i + 1), ini, conf, fin))
    return loans


def write_sample_tape(path, n=16, seed=7):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Tape"
    cols = columns()
    _header(ws, cols)
    for label, tok, jt, ini, conf, fin in _synthetic_loans(n, seed):
        for vt, src in (("Initial Value", ini), ("Confidence Score", conf), ("Final Value", fin)):
            row = [tok, jt, vt] + [src.get(c_) if c_ not in ("Loan Number", "JPM Loan ID") else None for c_ in cols[3:]]
            ws.append(row)
        ws.cell(ws.max_row - 2, 1).comment = Comment("Sample case: " + label, "synthetic")
    for row in ws.iter_rows(min_row=2):
        for c_ in row:
            if isinstance(c_.value, dt.datetime):
                c_.number_format = "yyyy-mm-dd"
    ws.column_dimensions["A"].width = 14
    _readme(wb, True)
    _dict_and_log(wb, True)
    wb.save(path)
    return path


def write_blank_template(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Tape"
    _header(ws, columns())
    _readme(wb, False)
    _dict_and_log(wb, False)
    wb.save(path)
    return path


def write_field_dictionary_csv(path):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(FIELD_HEAD)
        w.writerows(field_rows())
    return path


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    os.makedirs(out, exist_ok=True)
    print(write_sample_tape(os.path.join(out, "Sample_Loan_Tape_MASKED.xlsx")))
    print(write_blank_template(os.path.join(out, "Loan_Tape_Template_MASKED.xlsx")))
    print(write_field_dictionary_csv(os.path.join(out, "field_dictionary.csv")))
