"""Excel view of one or more registries: the 'rule repository' workbook.

    build_workbook([registry1, registry2, ...], "Guideline_Repository.xlsx")

Sheets
  Summary                 counts per guideline (formulas over the other sheets)
  Rule_Repository         every rule in human form and machine form
  Documents_by_guideline  documents each guideline refers to
  Data_by_guideline       data elements each guideline's rules read, with source field and mapping status
  Distinct_documents      one row per document id across guidelines
  Distinct_data_elements  one row per data element across guidelines
  Matrix                  data element x guideline: how many rules read it
Contains rule text and short guideline quotes only. No loan data.
"""
import json
import collections
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .. import dsl

NAVY, GOLD = PatternFill("solid", fgColor="1F3864"), PatternFill("solid", fgColor="7F6000")
F_H, F_B = Font(name="Arial", bold=True, color="FFFFFF", size=10), Font(name="Arial", size=9)


def _head(ws, cols, widths, fills=None):
    ws.append(cols)
    for i, c in enumerate(ws[1], 1):
        c.font = F_H
        c.fill = (fills or {}).get(cols[i - 1], NAVY)
        c.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[get_column_letter(i)].width = widths[i - 1]
    ws.freeze_panes = "A2"


def _body(ws):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = F_B
            c.alignment = Alignment(vertical="top")


def _reads(rule):
    return list(dict.fromkeys([x for x in (rule.get("check_in") or []) if "." in x] + dsl.data_points_in(rule.get("machine"))))


def build_workbook(registries, path):
    names = [r["guideline"].get("short") or r["guideline"]["name"] for r in registries]
    wb = openpyxl.Workbook()
    S = wb.active
    S.title = "Summary"
    R = wb.create_sheet("Rule_Repository")
    DG = wb.create_sheet("Documents_by_guideline")
    EG = wb.create_sheet("Data_by_guideline")
    DD = wb.create_sheet("Distinct_documents")
    DE = wb.create_sheet("Distinct_data_elements")
    MX = wb.create_sheet("Matrix")

    # ---- Rule_Repository
    rc = ["Guideline", "Registry version", "Rule id", "Guideline section", "Category", "Guide page(s)", "Rule title",
          "HUMAN: rule in plain words", "HUMAN: applies to", "HUMAN: threshold", "HUMAN: short source quote(s), verbatim", "HUMAN: if it fails",
          "Review status", "Executable", "Field mapping status", "Guide conflict recorded", "Note / why not executable",
          "MACHINE: applies when", "MACHINE: passes when", "MACHINE: fail status", "MACHINE: data elements read", "MACHINE: JSON form"]
    _head(R, rc, [22, 22, 10, 28, 14, 9, 34, 50, 26, 24, 50, 40, 14, 10, 11, 10, 30, 40, 50, 10, 40, 60], {c: GOLD for c in rc if c.startswith("MACHINE")})
    for reg, nm in zip(registries, names):
        ver = reg["guideline"].get("version_label") or reg["guideline"].get("effective") or ""
        for r in reg["rules"]:
            mt = r.get("machine_text") or {}
            R.append([nm, ver, r["id"], r["section"], r["category"], ", ".join(map(str, r.get("pages") or [])), r["title"],
                      r["human_readable"], r["applies_to"], r.get("threshold") or "", " | ".join(r["source_quotes"]), r["if_it_fails"],
                      r.get("review_status", ""), "Yes" if r.get("machine") else "No", r.get("mapping_status") or "", "Yes" if r.get("guide_conflict") else "",
                      r.get("not_testable_reason") or "", mt.get("scope", ""), mt.get("test", ""), mt.get("fail_status", ""),
                      ", ".join(_reads(r)), json.dumps(r["machine"], separators=(",", ":")) if r.get("machine") else ""])
    R.auto_filter.ref = R.dimensions
    _body(R)

    # ---- documents
    _head(DG, ["Guideline", "Lender", "Lien", "Document id", "Document name", "What it holds", "Age or validity limit", "Where this comes from"], [24, 20, 12, 22, 40, 50, 50, 24])
    doc_g = collections.OrderedDict()
    for reg, nm in zip(registries, names):
        g = reg["guideline"]
        listed = {d["id"]: d for d in reg.get("documents", [])}
        inferred = {}
        for e in reg.get("data_elements", []):
            if e["id"] in {x for r in reg["rules"] for x in _reads(r)} and e["document"] not in listed:
                inferred[e["document"]] = dict(id=e["document"], name=e["document"], holds="", age_or_validity="")
        for d, src in [(x, "Registry documents list") for x in listed.values()] + [(x, "INFERRED from the data elements the rules read") for x in inferred.values()]:
            DG.append([nm, g.get("lender", ""), g.get("lien", ""), d["id"], d["name"], d.get("holds", ""), d.get("age_or_validity", ""), src])
            doc_g.setdefault(d["id"], dict(name=d["name"], holds=d.get("holds", ""), gl=[]))["gl"].append(nm)
    _body(DG)

    # ---- data elements
    _head(EG, ["Guideline", "Lien", "Document", "Data element", "Type", "Source field", "Mapping status", "Rules that read it", "Rule count", "Note"], [24, 12, 22, 40, 10, 34, 12, 40, 9, 50])
    el_g = collections.OrderedDict()
    for reg, nm in zip(registries, names):
        users = collections.defaultdict(list)
        for r in reg["rules"]:
            for x in _reads(r):
                users[x].append(r["id"])
        byid = {e["id"]: e for e in reg.get("data_elements", [])}
        for x in sorted(users):
            e = byid.get(x, dict(id=x, document=x.split(".")[0], type=None, source_field=None, mapping_status="UNKNOWN", note="Not declared in the registry"))
            EG.append([nm, reg["guideline"].get("lien", ""), e["document"], x, e.get("type"), e.get("source_field") or "Not on the file", e.get("mapping_status") or "", ", ".join(users[x]), len(users[x]), e.get("note", "")])
            slot = el_g.setdefault(x, dict(document=e["document"], type=e.get("type"), source=e.get("source_field"), status=e.get("mapping_status"), gl=collections.OrderedDict()))
            slot["gl"][nm] = len(users[x])
        for x, e in byid.items():
            if x not in users:
                EG.append(["Registry only (no rule reads it)", "", e["document"], x, e.get("type"), e.get("source_field") or "Not on the file", e.get("mapping_status") or "", "", 0, e.get("note", "")])
    _body(EG)

    _head(DD, ["Document id", "Document name", "What it holds", "Guidelines that refer to it", "Guideline count", "Data elements (distinct)"], [24, 44, 50, 60, 10, 12])
    for i, (d, v) in enumerate(sorted(doc_g.items()), start=2):
        DD.append([d, v["name"], v["holds"], ", ".join(dict.fromkeys(v["gl"])), len(set(v["gl"])), f'=COUNTIFS(Distinct_data_elements!A:A,A{i},Distinct_data_elements!G:G,">0")'])
    _body(DD)

    _head(DE, ["Document", "Data element", "Type", "Source field", "Mapping status", "Guidelines that read it", "Guideline count", "Rules reading it (total)"], [22, 40, 10, 34, 12, 60, 10, 12])
    for x, v in sorted(el_g.items(), key=lambda kv: (kv[1]["document"], kv[0])):
        DE.append([v["document"], x, v["type"], v["source"] or "Not on the file", v["status"], ", ".join(v["gl"]), len(v["gl"]), sum(v["gl"].values())])
    _body(DE)

    _head(MX, ["Document", "Data element"] + names + ["Guidelines"], [22, 40] + [16] * len(names) + [11])
    last = get_column_letter(2 + len(names))
    for n, (x, v) in enumerate(sorted(el_g.items(), key=lambda kv: (kv[1]["document"], kv[0])), start=2):
        MX.append([v["document"], x] + [v["gl"].get(nm) for nm in names] + [f"=COUNT(C{n}:{last}{n})"])
    _body(MX)

    # ---- Summary (formulas)
    S.append(["Documents, data elements and rules by guideline"]); S["A1"].font = Font(name="Arial", bold=True, size=12)
    S.append(["Counts are formulas over the other sheets. No loan data is in this workbook."])
    S.append([])
    _head_row = ["Guideline", "Lender", "Lien", "Rules", "Executable rules", "Documents", "Data elements read by rules"]
    S.append(_head_row)
    for c in S[4]:
        c.font, c.fill = F_H, NAVY
    for k, (reg, nm) in enumerate(zip(registries, names), start=5):
        g = reg["guideline"]
        S.append([nm, g.get("lender", ""), g.get("lien", ""), f"=COUNTIF(Rule_Repository!A:A,A{k})", f'=COUNTIFS(Rule_Repository!A:A,A{k},Rule_Repository!N:N,"Yes")',
                  f"=COUNTIF(Documents_by_guideline!A:A,A{k})", f"=COUNTIF(Data_by_guideline!A:A,A{k})"])
    e = 4 + len(registries)
    S.append(["Total", "", "", f"=SUM(D5:D{e})", f"=SUM(E5:E{e})", f"=SUM(F5:F{e})", f"=SUM(G5:G{e})"])
    S.append([])
    S.append(["Distinct documents across guidelines", "", "", "", "", f"=COUNTA(Distinct_documents!A:A)-1"])
    S.append(["Distinct data elements read by rules", "", "", "", "", "", f'=COUNTIF(Distinct_data_elements!G:G,">0")'])
    S.append([])
    S.append(["Notes"])
    for t in ("Documents come from each registry's documents list. Where a registry has none, documents are INFERRED from the data elements its rules read.",
              "Mapping status: VERIFIED = decoded from the client's code tables; INFERRED = reasoned, to be confirmed; NONE or UNMAPPED = no source field yet.",
              "The same real field can appear under two names across guidelines (for example Loan.LienPosition and Note.LienPosition). Names are not merged automatically."):
        S.append([t])
    S.column_dimensions["A"].width = 42
    for col in "BCDEFG":
        S.column_dimensions[col].width = 18
    _body(S)
    for c in S[4]:
        c.font = F_H
    wb.save(path)
    return path
