import React, { useMemo, useState } from "react";
import "./LoanList.css";

/**
 * Loan list page for a rules run. Same content as the "Loan list" tab of the POC HTML page.
 *
 * Props
 *   loans       array from loan_list.json (see ../schemas/loan_list.schema.json). Required.
 *   reportHref  optional function (loanRef) => url of that loan's PDF report. When given, each expanded loan shows a link.
 *   groupLabels optional object { A: "text", ... } shown beside the group filter buttons (defaults to the group letters).
 *
 * The component holds no data of its own and makes no network calls. The parent fetches loan_list.json from the module's API.
 */
const STATUS_LABEL = { PASS: "PASS", FAIL: "FAIL", REVIEW: "REVIEW", DATA_MISSING: "DATA MISSING", NOT_APPLICABLE: "N/A", CLEAN: "CLEAN" };
const CHANGE_NOTE = { chg: "changed by review", fill: "filled in by review" };

const fmt = (v, suffix = "") => (v === null || v === undefined || v === "" ? "" : String(v) + suffix);
const money = (v) => (v ? "$" + Math.round(v).toLocaleString("en-US") : "");

export function StatusPill({ status }) {
  return <span className={"gl-pill gl-" + String(status).toLowerCase()}>{STATUS_LABEL[status] || status}</span>;
}

function Facts({ L }) {
  const facts = [
    ["Guideline set on file", L.guide], ["Seller matches guideline lender", L.ams_seller || "No"], ["Occupancy", L.occ],
    ["Property", (L.ptype || "") + (L.units ? ", " + L.units + " unit" : "")], ["Term (as on file)", L.term], ["QM designation", L.qm],
    ["Doc type", L.doc], ["Valuation type", L.val], ["Initial \u2192 Final", L.outcome_i + " \u2192 " + L.outcome],
    ["Checks changed / filled by review", L.changed + " / " + L.filled], ["Fields still missing", (L.missing || []).join(", ") || "None"],
  ];
  return (
    <div className="gl-facts">
      {facts.map(([k, v]) => (
        <div key={k}><b>{k}</b>{v === "" || v == null ? "\u2014" : String(v)}</div>
      ))}
    </div>
  );
}

function Detail({ L, reportHref, onDownloadPdf }) {
  const [showAll, setShowAll] = useState(false);
  const rules = Array.isArray(L.rules) ? L.rules : [];
  const quiet = (r) => r.f === "PASS" || r.f === "NOT_APPLICABLE";
  const hidden = rules.filter(quiet).length;
  const rows = rules.filter((r) => showAll || !quiet(r));
  return (
    <tr className="gl-drill" id={"d-" + L.ref}>
      <td colSpan={15}>
        <Facts L={L} />
        {onDownloadPdf ? (
          <button type="button" className="gl-report gl-linkbtn" onClick={() => onDownloadPdf(L.ref)}>
            Download the PDF rule trace report for {L.ref}
          </button>
        ) : (
          reportHref && <a className="gl-report" href={reportHref(L.ref)}>Download the PDF rule trace report for {L.ref}</a>
        )}
        <div className="gl-tablewrap">
          <table className="gl-rt">
            <thead><tr><th>Rule</th><th>Rule and action</th><th>Final</th><th>Initial</th><th>Values used (Final)</th><th>Reason</th><th>Mapping</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.rule} className={quiet(r) ? "gl-quiet" : ""}>
                  <td className="gl-rl">{r.rule}</td>
                  <td>{r.title}{(r.f === "FAIL" || r.f === "REVIEW") && r.action ? <div className="gl-act">Action: {r.action}</div> : null}</td>
                  <td><StatusPill status={r.f} /></td>
                  <td><StatusPill status={r.i} />{r.chg ? <div className="gl-chg">{CHANGE_NOTE.chg}</div> : r.fill ? <div className="gl-chg">{CHANGE_NOTE.fill}</div> : null}</td>
                  <td className="gl-in">{r.inputs || "\u2014"}</td>
                  <td>{r.reason}</td>
                  <td className="gl-mp">{r.map}{r.conf != null ? <div className="gl-in">conf {r.conf}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {hidden > 0 && (
          <button type="button" className="gl-linkbtn" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Hide PASS and N/A rules" : "Show the " + hidden + " PASS and N/A rules"}
          </button>
        )}
      </td>
    </tr>
  );
}

function Segmented({ label, value, options, onChange }) {
  return (
    <div className="gl-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export default function LoanList({ loans = [], reportHref, onDownloadPdf, groupLabels = {} }) {
  const safeLoans = useMemo(() => (Array.isArray(loans) ? loans : []), [loans]);
  const [group, setGroup] = useState("");
  const [outcome, setOutcome] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const groups = useMemo(() => [...new Set(safeLoans.map((l) => l.group).filter(Boolean))].sort(), [safeLoans]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return safeLoans.filter((L) => {
      if (group && L.group !== group) return false;
      if (outcome === "CHG") { if (L.outcome === L.outcome_i) return false; }
      else if (outcome && L.outcome !== outcome) return false;
      if (!needle) return true;
      return [L.ref, L.state, L.guide, L.product, L.ptype, L.qm].concat(L.fails || [], L.reviews || []).join(" ").toLowerCase().includes(needle);
    });
  }, [safeLoans, group, outcome, q]);
  const totalPages = Math.max(1, Math.ceil(shown.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return shown.slice(start, start + pageSize);
  }, [shown, safePage, pageSize]);
  const toggle = (ref) => setOpen((o) => ({ ...o, [ref]: !o[ref] }));

  return (
    <section className="gl-loanlist" aria-label="Loan list">
      <div className="gl-filters">
        <Segmented label="Group" value={group} onChange={(v) => { setGroup(v); setPage(1); }}
          options={[["", "All groups"], ...groups.map((g) => [g, groupLabels[g] ? g + ". " + groupLabels[g] : "Group " + g])]} />
        <Segmented label="Outcome" value={outcome} onChange={(v) => { setOutcome(v); setPage(1); }}
          options={[["", "All"], ["FAIL", "FAIL"], ["REVIEW", "REVIEW"], ["CLEAN", "CLEAN"], ["CHG", "Changed by review"]]} />
        <input type="search" aria-label="Search loans" placeholder="Search ref, state, rule id, guideline set" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <span className="gl-count">{shown.length} of {safeLoans.length} loans {"\u00b7"} '?' marks a review rule</span>
      </div>
      <div className="gl-tablewrap">
        <table className="gl-lt">
          <thead>
            <tr><th>Loan</th><th>Group</th><th>Final</th><th>Initial</th><th>FAIL</th><th>REVIEW</th><th>DATA MISSING</th><th>Failed rules</th>
              <th>State</th><th>Lien</th><th>Product</th><th>FICO</th><th>HCLTV</th><th>DTI</th><th>Amount</th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={15}>No loans match these filters.</td></tr>}
            {paged.map((L) => {
              const isOpen = !!open[L.ref];
              const counts = L.n || {};
              const failed = (L.fails || []).concat((L.reviews || []).map((x) => x + "?")).join(", ");
              return (
                <React.Fragment key={L.ref}>
                  <tr className="gl-lrow" aria-expanded={isOpen} onClick={() => toggle(L.ref)}>
                    <td className="gl-ref"><button type="button" aria-expanded={isOpen} aria-controls={"d-" + L.ref}>{L.ref}</button></td>
                    <td>{L.group}</td><td><StatusPill status={L.outcome} /></td><td><StatusPill status={L.outcome_i} /></td>
                    <td className="gl-num">{counts.FAIL ?? 0}</td><td className="gl-num">{counts.REVIEW ?? 0}</td><td className="gl-num">{counts.DATA_MISSING ?? 0}</td>
                    <td className="gl-rl">{failed}</td><td>{fmt(L.state)}</td><td>{fmt(L.lien)}</td><td>{fmt(L.product)}</td>
                    <td className="gl-num">{fmt(L.fico)}</td><td className="gl-num">{fmt(L.hcltv, "%")}</td><td className="gl-num">{fmt(L.dti, "%")}</td>
                    <td className="gl-num">{money(L.amount)}</td>
                  </tr>
                  {isOpen && <Detail L={L} reportHref={reportHref} onDownloadPdf={onDownloadPdf} />}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {shown.length > 0 && (
        <div className="gl-pager" role="navigation" aria-label="Loan list pagination">
          <span className="gl-count">
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, shown.length)} of {shown.length}
          </span>
          <div className="gl-pager-controls">
            <label className="gl-count">
              Rows:{" "}
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
              >
                {[25, 50, 100, 250].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Prev
            </button>
            <span className="gl-count">Page {safePage} of {totalPages}</span>
            <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
