"""Adapter: DI 2.0 HITL loan file  ->  data elements used by the AmeriSave v2.8 rules.

Ported unchanged in logic from the POC (run_ams_hitl.py, sections 2 and 4), so results match the POC.
Each MAP row is (data element id, HITL source column(s), mapping status, function that turns the row into the value, note).
  VERIFIED = column meaning decoded from the client's code tables (Appendices A-X of the client's export map)
  INFERRED = reasoned, to be confirmed
  NONE     = the HITL file has no field for it, so any rule that needs it returns DATA_MISSING

This file is one adapter. A second tape layout, or a guideline that reads other data elements, needs its own adapter with the
same shape (docs/05_tape_template_and_adapter.md). The 'code maps' below are the client's, not generic mortgage codes.
"""
import datetime

from ..engine import Loan, Missing, to_number

# (dpid, HITL source columns, status, how)  status: VERIFIED / INFERRED / NONE
def code(v):
    v = to_number(v)
    return None if v in (None, "") else v
def flag_yn(v):
    v = code(v)
    return {0: "No", 1: "Yes"}.get(v)
def flag01(v):
    v = code(v)
    return v if v in (0, 1) else None

TILA = {1: "QM: Safe Harbor APOR (APOR SH)", 5: "QM: Safe Harbor APOR (APOR SH)",
        4: "QM: Higher Priced APOR (APOR HP)", 6: "QM: Higher Priced APOR (APOR HP)",
        7: "Non-QM: Lender documented all ATR UW factors",
        2: "QM - Agency Safe Harbor", 3: "QM - Agency Rebuttable Presumption", 8: "Non-QM / Non-Compliant", 9: "Out of Scope, N/A"}
PROPTYPE = {1: "Single Family Detached", 7: "PUD", 6: "PUD", 37: "PUD", 3: "Condominium", 38: "Condominium", 4: "Condominium High Rise",
            13: "Two Family", 14: "Three Family", 15: "Four Family", 12: "1 Family Attached", 8: "Townhouse", 2: "Co-op", 5: "Condotel"}
VALTYPE = {3: "1004 URAR", 5: "2055 Exterior Only Inspection Report", 7: "AVM", 1: "Tax Assessment", 2: "Drive-By Form 704",
           6: "2055 with Interior Inspection", 9: "Desk Review", 10: "BPO", 11: "BPO", 17: "Property Inspection Waiver", 18: "Hybrid", 8: "No Appraisal/Stated Value"}
RESID = {1: "US Citizen", 2: "Permanent Non-US Citizen", 3: "Non-Permanent Non-US Citizen", 4: "Foreign National"}
DOCTYPE = {"FULL - 2 Year": "2YR Full Doc", "FULL - 1 Year": "1YR Full Doc", "FULL - Retirement Income": "Retirement Income Doc Verified"}
BTYPE = {"Natural Person": "Individuals", "Trust": "Individuals and as Trustee"}

def months_between(a, b):
    return (b.year - a.year) * 12 + (b.month - a.month) - (1 if b.day < a.day else 0)

MAP = [
    ("Note.NoteDate", ["Orign Date"], "INFERRED", lambda r: r["Orign Date"], "Origination date treated as the note date"),
    ("Note.LienPosition", ["Lien Position"], "VERIFIED", lambda r: code(r["Lien Position"]) if code(r["Lien Position"]) in (1, 2) else None, "Appendix M; 99 = unknown -> missing"),
    ("Note.OriginalBalance", ["Orign Loan Prin Bal"], "VERIFIED", lambda r: code(r["Orign Loan Prin Bal"]), ""),
    ("HELOCAgreement.CreditLimit", ["HELOC Limit"], "VERIFIED", lambda r: code(r["HELOC Limit"]), ""),
    ("HELOCAgreement.HELOCFlag", ["Is Heloc"], "VERIFIED", lambda r: flag_yn(r["Is Heloc"]), "Appendix 1 flag 0/1 -> No/Yes"),
    ("HELOCAgreement.DrawPeriodMonths", ["HELOC Orign Draw Term"], "VERIFIED", lambda r: code(r["HELOC Orign Draw Term"]), ""),
    ("Note.TermMonths", ["Orign Maturity Term"], "VERIFIED", lambda r: code(r["Orign Maturity Term"]), ""),
    ("Note.AmortizationType", ["ARM Flag"], "VERIFIED", lambda r: {0: 1, 1: 2}.get(code(r["ARM Flag"])), "Appendix N: ARM Flag 0 = Fixed -> amortization code 1 (fixed)"),
    ("Note.InterestRate", ["Orign Mortgage Rate"], "VERIFIED", lambda r: code(r["Orign Mortgage Rate"]), "Fraction"),
    ("Note.BalloonFlag", ["Balloon Flag"], "VERIFIED", lambda r: flag_yn(r["Balloon Flag"]), ""),
    ("Note.NegamFlag", [], "NONE", lambda r: None, "No negative-amortization field in the HITL file"),
    ("Note.InterestOnlyFlag", ["IO Flag at Orign"], "VERIFIED", lambda r: flag01(r["IO Flag at Orign"]), ""),
    ("Note.BuydownActiveFlag", ["Buydown Flag"], "VERIFIED", lambda r: flag_yn(r["Buydown Flag"]), ""),
    ("Note.SharedAppreciationFlag", ["Shared Appreciation Flag"], "VERIFIED", lambda r: flag01(r["Shared Appreciation Flag"]), ""),
    ("QMDetermination.LoanDesignation", ["TILA Status at Orign"], "INFERRED", lambda r: TILA.get(code(r["TILA Status at Orign"])),
     "Appendix U codes are VERIFIED; matching them to the guide's wording is INFERRED (1/5 -> Safe Harbor APOR, 4/6 -> Higher Priced, 7 -> Non-QM lender documented)"),
    ("QMDetermination.NonQMReason", [], "NONE", lambda r: None, "No field"),
    ("QMDetermination.HighCostFlag", [], "NONE", lambda r: None, "No high-cost (HOEPA) field in the HITL file"),
    ("LoanApplication.Occupancy", ["Occupancy"], "VERIFIED", lambda r: code(r["Occupancy"]) if code(r["Occupancy"]) in (1, 2, 3) else None, "Appendix D: 1 owner-occupied, 2 second home, 3 investment"),
    ("LoanApplication.LoanPurpose", ["Loan Purpose"], "VERIFIED", lambda r: code(r["Loan Purpose"]), "Appendix A"),
    ("LoanApplication.BackEndDTI", ["Back DTI at Orign"], "VERIFIED", lambda r: (code(r["Back DTI at Orign"]) or None), "Fraction; 0 treated as not captured"),
    ("LoanApplication.NumberOfBorrowers", ["Number of Borrowers"], "VERIFIED", lambda r: code(r["Number of Borrowers"]), ""),
    ("LoanApplication.CitizenshipStatus", ["Primary Borrower Residency Status"], "INFERRED", lambda r: RESID.get(code(r["Primary Borrower Residency Status"])),
     "Appendix R; code 3 'Non-resident Alien' read as the guide's non-permanent resident alien"),
    ("LoanApplication.ForeignNationalFlag", ["Primary Borrower Residency Status"], "VERIFIED",
     lambda r: (1 if code(r["Primary Borrower Residency Status"]) == 4 else 0) if code(r["Primary Borrower Residency Status"]) in (1, 2, 3, 4) else None, "Appendix R code 4 = Foreign National"),
    ("LoanApplication.BorrowerType", ["Borrower Type"], "INFERRED", lambda r: BTYPE.get(str(r["Borrower Type"]).strip(), r["Borrower Type"]),
     "Natural Person -> Individuals; Trust -> Individuals and as Trustee (trust type not on file); LLC / partnership kept as is"),
    ("LoanApplication.DocType", ["Doc Type"], "INFERRED", lambda r: DOCTYPE.get(str(r["Doc Type"]).strip(), r["Doc Type"]), "Wording mapped to the guide's 2YR / 1YR / retirement doc types"),
    ("CreditReport.BorrowerQualifyingScore", ["Orign Combined FICO Score"], "INFERRED", lambda r: code(r["Orign Combined FICO Score"]), "Combined (loan qualifying) score"),
    ("CreditReport.CoBorrowerScore", ["Orign Co-Borrower FICO Score"], "VERIFIED", lambda r: code(r["Orign Co-Borrower FICO Score"]), ""),
    ("CreditReport.CoBorrower3Score", ["Orign Co-Borrower 2 FICO Score"], "VERIFIED", lambda r: code(r["Orign Co-Borrower 2 FICO Score"]), ""),
    ("CreditReport.CoBorrower4Score", ["Orign Primary Borrower FICO Score"], "INFERRED", lambda r: code(r["Orign Primary Borrower FICO Score"]),
     "Primary borrower's own score, so the lowest-score check covers every borrower"),
    ("CreditReport.ReportDate", ["Orign FICO Date"], "INFERRED", lambda r: r["Orign FICO Date"], "Score date treated as the credit report date"),
    ("CreditReport.MonthsSinceBankruptcy", ["BK Discharge Date", "Orign Date"], "INFERRED",
     lambda r: months_between(r["BK Discharge Date"], r["Orign Date"]) if isinstance(r["BK Discharge Date"], datetime.datetime) and isinstance(r["Orign Date"], datetime.datetime) else None,
     "Months from discharge to note"),
    ("CreditReport.MonthsSinceForeclosure", [], "NONE", lambda r: None, "FC Sale Date is servicing data for the loan itself (stage 1 finding), not a borrower foreclosure"),
    ("AUSFindings.System", ["AUS Underwrite Flag"], "VERIFIED", lambda r: {1: "AUS", 0: "Manual Underwriting"}.get(code(r["AUS Underwrite Flag"])), ""),
    ("AUSFindings.Recommendation", ["AUS Underwrite Flag"], "INFERRED", lambda r: {1: "Approve Eligible", 0: "Manual Underwriting"}.get(code(r["AUS Underwrite Flag"])),
     "File shows only that an AUS was used, not its finding; AUS used is read as an approve/eligible finding"),
    ("Appraisal.ValuationType", ["Orign Property Val Type"], "VERIFIED", lambda r: VALTYPE.get(code(r["Orign Property Val Type"])),
     "Appendix E: 3 = full URAR family (1004/1025/1073), 5 = 2055 exterior, 7 = AVM; 99 = missing"),
    ("Appraisal.EffectiveDate", ["Orign Property Val Date"], "INFERRED", lambda r: r["Orign Property Val Date"], "Treated as the valuation effective date"),
    ("Appraisal.AVMConfidence", [], "NONE", lambda r: None, "No AVM confidence field"),
    ("Appraisal.AVMFSD", [], "NONE", lambda r: None, "No FSD field"),
    ("Appraisal.PropertyType", ["Property Type"], "VERIFIED", lambda r: PROPTYPE.get(code(r["Property Type"]), "Appendix C code %s" % code(r["Property Type"]) if code(r["Property Type"]) not in (None, 98, 99) else None),
     "Appendix C: 1 SFD, 7 PUD, 3 condo low rise, 4 condo high rise, 13/14/15 two/three/four family, 12 one-family attached"),
    ("Appraisal.Units", ["Units"], "VERIFIED", lambda r: code(r["Units"]), ""),
    ("Appraisal.PropertyState", ["Property State"], "VERIFIED", lambda r: r["Property State"], ""),
    ("Appraisal.HCLTV", ["Orign Loan Prin Bal", "HELOC Limit", "Is Heloc", "Senior Loan Prin Bal", "Junior Loan Prin Bal at Orign", "Orign Property Val"], "INFERRED", None,
     "Recomputed: (loan amount, or HELOC line, + senior lien balance on a 2nd, or + junior balance on a 1st) / value. Compared with the file's Orign Combined LTV in the report"),
    ("TitleReport.SeniorLienOriginationDate", [], "NONE", lambda r: None, "No field"),
    ("FloodDocuments.Zone", ["Flood Zone Designation"], "VERIFIED", lambda r: r["Flood Zone Designation"], ""),
    ("FloodDocuments.CoverageIndicator", ["Flood Coverage Amount"], "INFERRED", lambda r: 1 if (code(r["Flood Coverage Amount"]) or 0) > 0 else None,
     "Coverage amount > 0 read as coverage in place"),
]
MAP_BY = {m[0]: m for m in MAP}

def hcltv(r):
    amt = code(r["HELOC Limit"]) if code(r["Is Heloc"]) == 1 else code(r["Orign Loan Prin Bal"])
    val = code(r["Orign Property Val"])
    sen = code(r["Senior Loan Prin Bal"])
    lien = code(r["Lien Position"])
    if not isinstance(amt, (int, float)) or not isinstance(val, (int, float)) or val <= 0:
        return None
    if lien == 2 and not isinstance(sen, (int, float)):
        return None
    jun = code(r.get("Junior Loan Prin Bal at Orign")) if lien == 1 else 0
    jun = jun if isinstance(jun, (int, float)) else 0
    return round((amt + (sen if lien == 2 else 0) + jun) / val, 6)

def dp_values(r):
    out = {}
    for dpid, cols, status, fn, note in MAP:
        if status == "NONE":
            v = None
        elif dpid == "Appraisal.HCLTV":
            v = hcltv(r)
        else:
            try:
                v = fn(r)
            except Exception:
                v = None
        if isinstance(v, str) and v.strip() in ("", "None"):
            v = None
        out[dpid] = v
    return out


def _amount(loan):
    return loan.get("HELOCAgreement.CreditLimit") if loan.get("HELOCAgreement.HELOCFlag") == "Yes" else loan.get("Note.OriginalBalance")
SCORES = ["CreditReport.BorrowerQualifyingScore", "CreditReport.CoBorrowerScore", "CreditReport.CoBorrower3Score", "CreditReport.CoBorrower4Score"]
def _lowest(loan):
    s = [x for x in (loan.get_optional(k) for k in SCORES) if isinstance(x, (int, float)) and x > 0]
    if not s:
        raise Missing("borrower scores")
    return min(s)
def _aus(loan):
    return loan.get("AUSFindings.Recommendation") == "Approve Eligible"
DERIVED = {"Loan.Amount": _amount, "CreditReport.LowestRepresentativeScore": _lowest, "Loan.AUSApproveEligible": _aus}
DERIVED_INPUTS = {"Loan.Amount": ["HELOCAgreement.HELOCFlag", "Note.OriginalBalance", "HELOCAgreement.CreditLimit"],
                  "CreditReport.LowestRepresentativeScore": SCORES, "Loan.AUSApproveEligible": ["AUSFindings.Recommendation"]}


def source_columns(dpids=None):
    """HITL columns the adapter reads (for the template and for validation)."""
    cols = []
    for m in MAP:
        if dpids is None or m[0] in dpids:
            for c_ in m[1]:
                if c_ not in cols:
                    cols.append(c_)
    return cols


REQUIRED_EXTRA_COLUMNS = ["Loan Number", "JPM Loan ID", "Guideline Set", "Seller Name", "Orign Combined LTV"]


# ------------------------------------------------------------------ what the loan list shows for each loan
OCC = {1: "Owner", 2: "Second home", 3: "Investment"}      # client Appendix D (VERIFIED)


def _pct(v):
    try:
        return round(float(v) * 100, 1)
    except (TypeError, ValueError):
        return None


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _s(v):
    return "" if v is None else (v.date().isoformat() if hasattr(v, "date") and callable(v.date) else str(v))


def facts(fv):
    """Loan-list columns from the Final data element values (fv). Blank where the data element is blank."""
    heloc = fv.get("HELOCAgreement.HELOCFlag")
    return dict(
        lien=_s(fv.get("Note.LienPosition")), product="HELOC" if heloc == "Yes" else ("Closed-end" if heloc == "No" else ""),
        state=_s(fv.get("Appraisal.PropertyState")), occ=OCC.get(fv.get("LoanApplication.Occupancy"), _s(fv.get("LoanApplication.Occupancy"))),
        ptype=_s(fv.get("Appraisal.PropertyType")), units=_s(fv.get("Appraisal.Units")), fico=_s(fv.get("CreditReport.BorrowerQualifyingScore")),
        hcltv=_pct(fv.get("Appraisal.HCLTV")), dti=_pct(fv.get("LoanApplication.BackEndDTI")),
        amount=_num(fv.get("Note.OriginalBalance")) or _num(fv.get("HELOCAgreement.CreditLimit")), term=_s(fv.get("Note.TermMonths")),
        qm=_s(fv.get("QMDetermination.LoanDesignation")), doc=_s(fv.get("LoanApplication.DocType")), val=_s(fv.get("Appraisal.ValuationType")))


class Adapter:
    """Bundle that the run needs from a tape layout."""
    name = "DI 2.0 HITL file (Initial / Confidence / Final rows)"
    MAP, MAP_BY, DERIVED, DERIVED_INPUTS = MAP, MAP_BY, DERIVED, DERIVED_INPUTS
    required_columns = sorted({c_ for m in MAP for c_ in m[1]} | set(REQUIRED_EXTRA_COLUMNS))
    dp_values = staticmethod(dp_values)
    facts = staticmethod(facts)


ADAPTER = Adapter()


# ------------------------------------------------------------------ grouping used in the POC (AmeriSave test on the 99-loan file)
import re as _re
_HELOAN = _re.compile(r"\bhel(o)?an\b|\bhelon\b", _re.I)


def poc_grouping(final_row, _fv=None):
    """POC grouping for the AmeriSave HELOAN test:
    A = 2nd lien whose own Guideline Set names a HELOAN; B = other 2nd liens; C = 1st lien or lien unknown (outside the product, AMS-001 fails by design)."""
    gs = _re.sub(r"\s+", " ", str(final_row.get("Guideline Set") or "")).strip()
    lien = code(final_row.get("Lien Position"))
    if lien == 2 and _HELOAN.search(gs) and "heloc" not in gs.lower():
        return "A", "A. 2nd lien, HELOAN standalone (another lender's guide)"
    if lien == 2:
        return "B", "B. 2nd lien, other CES / HELOC guide"
    return "C", "C. 1st lien or lien unknown (outside AMS product scope)"
