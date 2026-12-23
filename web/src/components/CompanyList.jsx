import Loading from "./Loading.jsx";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { ACCOUNT_SEGMENT_LABELS, ACCOUNT_SEGMENTS } from "../stages.js";
import DataTable from "./DataTable.jsx";
import CompanyDetail from "./CompanyDetail.jsx";
import NetSuiteSync from "./NetSuiteSync.jsx";
import ContactsImport from "./ContactsImport.jsx";

function fmtMoney(n) {
  return `$${Math.round(n || 0).toLocaleString()}`;
}

// Sorted in the browser: the whole list is already here for searching.
const COLS = [
  { key: "name", label: "Company", get: (c) => (c.name || "").toLowerCase(), render: (c) => (
    <span className="row-primary">{c.hot_lead && <span className="hot-lead-flame" title="Priority client">🔥</span>}{c.blacklisted && <span title="Blacklisted">⛔</span>}{c.name}</span>
  ) },
  { key: "account_segment", label: "Segment", get: (c) => ACCOUNT_SEGMENT_LABELS[c.account_segment] || "", render: (c) => <span className="badge badge-segment">{ACCOUNT_SEGMENT_LABELS[c.account_segment]}</span> },
  { key: "bid_count", label: "Bids", num: true, get: (c) => c.bid_count || 0 },
  { key: "won_count", label: "Won", num: true, get: (c) => c.won_count || 0, render: (c) => <span style={{ color: c.won_count > 0 ? "var(--green)" : undefined }}>{c.won_count}</span> },
  { key: "lost_count", label: "Lost", num: true, get: (c) => c.lost_count || 0, render: (c) => <span style={{ color: c.lost_count > 0 ? "var(--text-secondary)" : undefined }}>{c.lost_count}</span> },
  { key: "total_value", label: "Total value", num: true, get: (c) => c.total_value || 0, render: (c) => fmtMoney(c.total_value) },
];

export default function CompanyList({ access }) {
  const canHotLead = access?.can?.hot_lead ?? true; // cosmetic; the worker enforces it
  const [companies, setCompanies] = useState([]);
  const [q, setQ] = useState("");
  const [segment, setSegment] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [expiringHotLeads, setExpiringHotLeads] = useState([]);
  const [showImport, setShowImport] = useState(false);
  const isAdmin = access?.can?.admin === true;

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    const params = {};
    if (q) params.q = q;
    if (segment) params.segment = segment;
    api.listCompanies(params).then((data) => setCompanies(data.companies || [])).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [q, segment]);

  const loadExpiring = useCallback(() => {
    api.listNotifications("pending")
      .then((data) => setExpiringHotLeads((data.notifications || []).filter((n) => n.type === "hot_lead_expiring")))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    loadExpiring();
  }, [load, loadExpiring]);

  async function renewHotLead(n) {
    await api.patchCompany(n.company_id, { hot_lead: true });
    await api.ackNotification(n.id);
    loadExpiring();
    load();
  }

  async function letHotLeadExpire(n) {
    await api.patchCompany(n.company_id, { hot_lead: false });
    await api.ackNotification(n.id);
    loadExpiring();
    load();
  }

  return (
    <>
      {expiringHotLeads.map((n) => (
        <div className="notification-banner" key={n.id}>
          <span>🔥 {n.message}</span>
          <div style={{ display: "flex", gap: 8 }}>
            {canHotLead && <button className="btn btn-accent btn-sm" onClick={() => renewHotLead(n)}>Renew</button>}
            {canHotLead && <button className="btn btn-ghost btn-sm" onClick={() => letHotLeadExpire(n)}>Let it expire</button>}
          </div>
        </div>
      ))}
      {isAdmin && (
        <div style={{ marginBottom: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowImport((v) => !v)}>
            {showImport ? "Close imports" : "⬆ Import from NetSuite (CSV)"}
          </button>
          {showImport && <div className="card" style={{ marginTop: 10 }}><NetSuiteSync /><ContactsImport /></div>}
        </div>
      )}
      <div className="field-row" style={{ marginBottom: 12 }}>
        <div className="field" style={{ flex: 2 }}>
          <input placeholder="Search companies…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <select value={segment} onChange={(e) => setSegment(e.target.value)}>
            <option value="">All segments</option>
            {ACCOUNT_SEGMENTS.map((s) => <option key={s} value={s}>{ACCOUNT_SEGMENT_LABELS[s]}</option>)}
          </select>
        </div>
      </div>
      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {loading && companies.length === 0 && <Loading />}
      {!(loading && companies.length === 0) && !error && (
        <DataTable rows={companies} rowKey={(c) => c.id} cols={COLS} start={{ key: "name", dir: "asc" }} onRow={(c) => setSelectedId(c.id)} tall scroll empty="No companies match." />
      )}

      {selectedId && (
        <CompanyDetail id={selectedId} canHotLead={canHotLead} can={access?.can} onClose={() => setSelectedId(null)} onChanged={load} />
      )}
    </>
  );
}
