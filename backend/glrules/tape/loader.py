"""Read a PII-masked loan tape workbook.

Layout (same as the DI 2.0 HITL file; see samples/Sample_Loan_Tape_MASKED.xlsx and docs/05_tape_template_and_adapter.md)
  sheet 'Tape'          one header row; each loan has three rows: 'Initial Value', 'Confidence Score', 'Final Value' in column 'Value Type'
  sheet 'PII_Mask_Log'  must exist: it is the marker that the file went through the PII mask tool

Defence in depth: the loader refuses a file that is not marked masked, whose headers look like personal data, or whose cells hold
SSN-shaped or e-mail-shaped values. These checks do not replace the PII mask tool; they stop an unmasked file by mistake.
"""
import os
import re
import zipfile

import openpyxl
from openpyxl.utils.exceptions import InvalidFileException

PII_HEADERS = re.compile(r"(?i)\b(ssn|social security|first name|last name|middle name|borrower name|full name|co-?borrower name|"
                         r"date of birth|dob|birth ?date|street|address line|home address|e-?mail|phone|telephone|mobile)\b")
SSN = re.compile(r"^\d{3}-\d{2}-\d{4}$")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
VALUE_TYPES = {"Initial Value": "initial", "Confidence Score": "conf", "Final Value": "final"}


class UnmaskedFileError(Exception):
    pass


class TapeFormatError(Exception):
    pass


def assert_masked(path, wb):
    base = os.path.basename(path)
    if "_MASKED" not in base:
        raise UnmaskedFileError("Refusing a file whose name does not contain _MASKED: " + base)
    if "PII_Mask_Log" not in wb.sheetnames:
        raise UnmaskedFileError("Refusing a file without a PII_Mask_Log sheet: " + base)


def load_tape(path, adapter, sheet="Tape", key_columns=("Loan Number", "JPM Loan ID"), scan_rows=500):
    """Returns (loans, info). loans = list of dicts {key, row, initial, conf, final} in file order.
    Raises UnmaskedFileError or TapeFormatError with a message a person can act on."""
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except (InvalidFileException, zipfile.BadZipFile, EOFError, KeyError, OSError, ValueError) as exc:
        raise TapeFormatError(
            "Could not open the Excel workbook. Please upload a valid, unencrypted .xlsx file."
        ) from exc

    try:
        assert_masked(path, wb)
        if sheet not in wb.sheetnames:
            raise TapeFormatError("Sheet %r not found. Sheets in the file: %s" % (sheet, wb.sheetnames))
        rows = list(wb[sheet].iter_rows(values_only=True))
    finally:
        wb.close()

    if not rows:
        raise TapeFormatError("The Tape sheet is empty")
    H = list(rows[0])
    bad = [h for h in H if isinstance(h, str) and PII_HEADERS.search(h)]
    if bad:
        raise UnmaskedFileError("Column headers look like personal data, so the file is refused: %s" % bad[:5])
    for r in rows[1:scan_rows]:
        for v in r:
            if isinstance(v, str) and (SSN.match(v.strip()) or EMAIL.match(v.strip())):
                raise UnmaskedFileError("A cell holds an SSN-shaped or e-mail-shaped value, so the file is refused. Run the PII mask tool first.")
    missing = [c for c in list(adapter.required_columns) + ["Value Type"] if c not in H]
    if missing:
        raise TapeFormatError("The Tape sheet is missing required column(s): %s" % missing)
    vt = H.index("Value Type")
    kidx = [H.index(k) for k in key_columns]

    def _cell(r, idx):
        return r[idx] if idx < len(r) else None

    def rowdict(r):
        return {h: _cell(r, i) for i, h in enumerate(H) if h}

    L, issues = {}, []
    for n, r in enumerate(rows[1:], start=2):
        if not r or all(v in (None, "") for v in r):
            continue
        vt_val = _cell(r, vt)
        kind = VALUE_TYPES.get(vt_val)
        if kind is None:
            issues.append("row %d: unknown Value Type %r (expected one of %s)" % (n, vt_val, list(VALUE_TYPES)))
            continue
        key = tuple(_cell(r, i) for i in kidx)
        d = L.setdefault(key, {})
        d[kind] = rowdict(r)
        if kind == "final":
            d["row"] = n
    if not L:
        hint = f" ({issues[0]})" if issues else ""
        raise TapeFormatError(f"No valid loan rows found in the Tape sheet{hint}.")
    incomplete = [k for k, v in L.items() if not {"initial", "conf", "final"} <= set(v)]
    if incomplete:
        raise TapeFormatError("%d loan(s) do not have all three rows (Initial Value, Confidence Score, Final Value). First: row-group key #%d" %
                              (len(incomplete), list(L).index(incomplete[0]) + 1))
    loans = [dict(key=k, row=v["row"], initial=v["initial"], conf=v["conf"], final=v["final"]) for k, v in L.items()]
    return loans, dict(loans=len(loans), issues=issues, columns=len(H))
