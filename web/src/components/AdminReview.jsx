import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import Loading from "./Loading.jsx";
import DuplicateFinder from "./DuplicateFinder.jsx";

// Admin review (Ben, 2026-10-21): the things leadership should look at in one place.
// Priority-client RFQs an estimator declined are a queue to work through (follow up
// with the customer personally, then mark it done); overrides, blacklisted clients and
// priority clients are lists to keep an eye on.
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : "—");

function Section({ title, count, tip, children, empty }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div className="card-title">{title}{count != null ? ` (${count})` : ""}</div>
      {tip && <div className="field-help" style={{ marginBottom: 8, maxWidth: 760 }}>{tip}</div>}
      {count === 0 ? <div className="empty-state">{empty}</div> : children}
    </div>
  );
}

function DeclinedRow({ item, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = item.status === "open";
  async function done() {
    setBusy(true); setError(null);
    try { await api.resolveReviewItem(item.id, note); onDone(); } catch (e) { setError(e.data?.detail || e.message); setBusy(false); }
  }
  return (
    <div className="card" style={{ marginBottom: 8, opacity: open ? 1 : 0.7 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontWeight: 600 }}>🔥 {item.company_name || "(unknown client)"} <span className="row-secondary">· {item.project_name || item.rfq_ref}</span></div>
          <div className="row-secondary">Declined by {item.actor || "an estimator"} on {fmtDate(item.created_at)}</div>
          <div style={{ marginTop: 6, fontSize: 13 }}><strong>Reason given:</strong> {item.reason || "(none)"}</div>
          {!open && <div className="field-help" style={{ marginTop: 4 }}>Followed up by {item.resolved_by} on {fmtDate(item.resolved_at)}{item.resolution_note ? `: ${item.resolution_note}` : ""}</div>}
        </div>
        {open && (
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
            <input placeholder="What was done (optional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 220 }} />
            <button className="btn btn-accent btn-sm" disabled={busy} onClick={done}>{busy ? "…" : "Mark followed up"}</button>
          </div>
        )}
      </div>
      {error && <div className="login-error" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

const FIX_KINDS = { procore_company_link: "Company picked by hand", data_fix: "Record to fix" };
const DETAIL_LABELS = { ns_name: "NetSuite", ns_customer_id: "NetSuite id", procore_name: "Procore", procore_vendor_id: "Procore id" };

function FixRow({ item, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = item.status === "open";
  const link = item.kind === "procore_company_link";
  async function decide(decision) {
    setBusy(true); setError(null);
    try { await api.resolveReviewItem(item.id, note, decision); onDone(); } catch (e) { setError(e.data?.detail || e.message); setBusy(false); }
  }
  const details = Object.entries(item.details || {}).filter(([, v]) => v !== null && v !== "");
  return (
    <div className="card" style={{ marginBottom: 8, opacity: open ? 1 : 0.7 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ maxWidth: 640 }}>
          <div style={{ fontWeight: 600 }}>{item.summary}</div>
          <div className="row-secondary">{FIX_KINDS[item.kind] || item.kind} · reported by {item.actor || "—"} on {fmtDate(item.created_at)}{item.rfq_ref ? ` · ${item.rfq_ref}` : ""}</div>
          {details.length > 0 && <div style={{ marginTop: 6, fontSize: 13 }}>{details.map(([k, v]) => <div key={k}><span className="row-secondary">{DETAIL_LABELS[k] || k}:</span> {String(v)}</div>)}</div>}
          {link && open && <div className="field-help" style={{ marginTop: 4 }}>Make the link in NetSuite first, then approve. Approving saves it in CRM only.</div>}
          {!open && <div className="field-help" style={{ marginTop: 4 }}>{item.status === "dismissed" ? "Dismissed" : "Done"} by {item.resolved_by} on {fmtDate(item.resolved_at)}{item.resolution_note ? `: ${item.resolution_note}` : ""}</div>}
        </div>
        {open && (
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
            <input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 200 }} />
            <button className="btn btn-accent btn-sm" disabled={busy} onClick={() => decide("approved")}>{link ? "Approve" : "Mark fixed"}</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => decide("dismissed")}>Dismiss</button>
          </div>
        )}
      </div>
      {error && <div className="login-error" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export default function AdminReview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => api.getAdminReview().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (error) return <div className="card" style={{ color: "var(--red)" }}>{error}</div>;
  if (!data) return <Loading />;

  const open = data.declined.filter((d) => d.status === "open");
  const closed = data.declined.filter((d) => d.status !== "open");
  const daysLeft = (p) => {
    if (p.priority_permanent) return "permanent";
    if (!p.hot_lead_set_at) return "—";
    const left = 37 - Math.floor((Date.now() - new Date(p.hot_lead_set_at).getTime()) / 86400000);
    return left > 0 ? `expires in ${left} day${left === 1 ? "" : "s"}` : "expiring now";
  };

  const fixes = data.fixes || [];
  return (
    <>
      <Section
        title="Needs fixing"
        count={fixes.filter((f) => f.status === "open").length}
        tip="Records a person has to look at. Nothing here changes on its own."
        empty="Nothing to fix."
      >
        {fixes.filter((f) => f.status === "open").map((f) => <FixRow key={f.id} item={f} onDone={load} />)}
      </Section>
      {fixes.some((f) => f.status !== "open") && (
        <details style={{ marginBottom: 24 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Fixed or dismissed in the last 30 days ({fixes.filter((f) => f.status !== "open").length})</summary>
          <div style={{ marginTop: 8 }}>{fixes.filter((f) => f.status !== "open").map((f) => <FixRow key={f.id} item={f} onDone={load} />)}</div>
        </details>
      )}
      <Section
        title="Declined priority-client RFQs: follow up"
        count={open.length}
        tip="A priority client's RFQ that an estimator declined in SCOUT. Contact the customer personally, then mark it followed up."
        empty="Nothing waiting. No priority-client RFQ is sitting declined."
      >
        {open.map((d) => <DeclinedRow key={d.id} item={d} onDone={load} />)}
      </Section>
      {closed.length > 0 && (
        <details style={{ marginBottom: 24 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Followed up in the last 60 days ({closed.length})</summary>
          <div style={{ marginTop: 8 }}>{closed.map((d) => <DeclinedRow key={d.id} item={d} onDone={load} />)}</div>
        </details>
      )}

      <Section
        title="SCOUT overrides (last 120 days)"
        count={data.overrides.length}
        tip="Bids scored No Bid that were submitted anyway, with who approved and why. Priority clients aren't listed here: the priority flag is their reason."
        empty="No overrides."
      >
        <table className="data-table">
          <thead><tr><th>Date</th><th>Client</th><th>Project</th><th>Approved by</th><th>Reason</th></tr></thead>
          <tbody>
            {data.overrides.map((o) => (
              <tr key={o.id}><td>{fmtDate(o.submitted_at)}</td><td>{o.client}</td><td>{o.project_name}</td><td>{o.override_approver || "—"}</td><td>{o.override_reason || "—"}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="🔥 Priority-client RFQs that scored below the line (last 180 days)"
        count={data.proceeds.length}
        tip="RFQs for priority clients that scored No Bid in SCOUT but went ahead anyway, without an override. These are the ones that would have failed without the priority flag."
        empty="None."
      >
        <table className="data-table">
          <thead><tr><th>Date</th><th>Client</th><th>Project</th><th className="num">Score</th><th>Estimator</th></tr></thead>
          <tbody>
            {data.proceeds.map((o) => (
              <tr key={o.id}><td>{fmtDate(o.submitted_at)}</td><td>{o.client}</td><td>{o.project_name}</td><td className="num">{o.total_score != null ? Number(o.total_score) : "—"}</td><td>{o.estimator || "—"}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="⛔ Blacklisted clients" count={data.blacklisted.length} empty="No blacklisted clients.">
        <table className="data-table">
          <thead><tr><th>Client</th><th>Reason</th><th>By</th><th>Date</th></tr></thead>
          <tbody>
            {data.blacklisted.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.blacklist_reason || "—"}</td><td>{c.blacklisted_by || "—"}</td><td>{fmtDate(c.blacklisted_at)}</td></tr>)}
          </tbody>
        </table>
      </Section>

      <Section title="🔥 Priority clients" count={data.priority.length} empty="No priority clients.">
        <table className="data-table">
          <thead><tr><th>Client</th><th>Reason</th><th>Set by</th><th>Since</th><th>Expiry</th></tr></thead>
          <tbody>
            {data.priority.map((c) => (
              <tr key={c.id}><td>{c.name}</td><td>{c.hot_lead_reason || "—"}</td><td>{c.hot_lead_set_by || "—"}</td><td>{fmtDate(c.hot_lead_set_at)}</td><td>{daysLeft(c)}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>
      <DuplicateFinder />
    </>
  );
}
