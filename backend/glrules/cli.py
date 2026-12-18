"""Command line for developers and for smoke tests. The product integration calls the same functions (glrules.api.service).

  python -m glrules validate  seed/AMS_registry.json
  python -m glrules repository seed/*_registry.json --out Rule_Repository.xlsx
  python -m glrules template  samples/
  python -m glrules run --registry seed/AMS_registry.json --tape samples/Sample_Loan_Tape_MASKED.xlsx --out out/ [--pdf LN-HITL-003 ...] [--pdf-all]
  python -m glrules extract --guideline-json meta.json --pdf guide.pdf --llm mypackage.mymodule:make_client --out registry.json
"""
import argparse
import importlib
import json
import sys

from .registry_io import load_registry, save_registry, validate_registry


def main(argv=None):
    ap = argparse.ArgumentParser(prog="glrules")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("validate"); s.add_argument("registry")
    s = sub.add_parser("repository"); s.add_argument("registries", nargs="+"); s.add_argument("--out", required=True)
    s = sub.add_parser("template"); s.add_argument("outdir")
    s = sub.add_parser("run"); s.add_argument("--registry", required=True); s.add_argument("--tape", required=True); s.add_argument("--out", required=True)
    s.add_argument("--pdf", nargs="*", default=[]); s.add_argument("--pdf-all", action="store_true")
    s = sub.add_parser("extract"); s.add_argument("--guideline-json", required=True); s.add_argument("--pdf", required=True)
    s.add_argument("--llm", required=True, help="module:function that returns an LLMClient"); s.add_argument("--out", required=True)
    a = ap.parse_args(argv)

    if a.cmd == "validate":
        errs = validate_registry(load_registry(a.registry))
        print("valid" if not errs else "\n".join(errs))
        return 0 if not errs else 1
    if a.cmd == "repository":
        from .export.repository_xlsx import build_workbook
        print(build_workbook([load_registry(p) for p in a.registries], a.out))
        return 0
    if a.cmd == "template":
        from .tape import template as t
        import os
        os.makedirs(a.outdir, exist_ok=True)
        for p in (t.write_sample_tape(os.path.join(a.outdir, "Sample_Loan_Tape_MASKED.xlsx")), t.write_blank_template(os.path.join(a.outdir, "Loan_Tape_Template_MASKED.xlsx")),
                  t.write_field_dictionary_csv(os.path.join(a.outdir, "field_dictionary.csv"))):
            print(p)
        return 0
    if a.cmd == "run":
        from .run.apply_rules import run_tape
        from .run.loan_list import write_outputs
        from .tape.adapter_di2_hitl import ADAPTER, poc_grouping
        from .tape.loader import load_tape
        import os
        reg = load_registry(a.registry)
        loans, info = load_tape(a.tape, ADAPTER)
        res = run_tape(reg, loans, ADAPTER, grouping=poc_grouping, source_name=os.path.basename(a.tape))
        print(write_outputs(res, a.out))
        if a.pdf or a.pdf_all:
            from .report.loan_pdf import generate_reports
            for p in generate_reports(res.loans, reg, os.path.join(a.out, "loan_reports"), refs=None if a.pdf_all else a.pdf):
                print(p)
        return 0
    if a.cmd == "extract":
        from .extraction.pipeline import extract_registry, pdf_pages
        mod, _, fn = a.llm.partition(":")
        llm = getattr(importlib.import_module(mod), fn)()
        res = extract_registry(json.load(open(a.guideline_json)), pdf_pages(a.pdf), llm)
        save_registry(res.registry, a.out)
        print("\n".join(res.log))
        if res.rejected:
            json.dump(res.rejected, open(a.out + ".rejected.json", "w"), indent=1)
        return 0


if __name__ == "__main__":
    sys.exit(main())
