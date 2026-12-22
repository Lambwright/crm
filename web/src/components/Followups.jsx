import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { STAGE_LABELS } from "../stages.js";
import { buildFollowUpDraft } from "../followupTemplates.js";
import BidDetail from "./BidDetail.jsx";
import Loading from "./Loading.jsx";

// Whole days past the follow-up date, by calendar day. The API sends the date
// as a full ISO timestamp ("2026-09-28T00:00:00.000Z"), so take just the
// YYYY-MM-DD part — appending a time to the whole string made every date
// invalid and every row read "due today".
function daysOverdue(dateStr) {
  if (!dateStr) return null;
  const due = new Date(String(dateStr).slice(0, 10) + "T00:00:00Z").getTime();
  if (Number.isNaN(due)) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - due) / 86400000);
}

export default function Followups({ user, access, assignableUsers = [], onNotificationsChanged }) {
  const [bids, setBids] = useState([]);
  const [help, setHelp] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [mineOnly, setMineOnly] = useState(true);
  const [upcoming, setUpcoming] = useState(false);
  const [selected, setSelected] = useState(null); // { id, prefillEmail }

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .listFollowups(mineOnly, upcoming)
      .then((data) => { setBids(data.bids || []); setHelp(data.help || []); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [mineOnly, upcoming]);

  useEffect(() => {
    load();
  }, [load]);

  function openFollowUp(bid) {
    const draft = buildFollowUpDraft(bid, {
      contactFirstName: bid.contact_first_name,
      contactEmail: bid.contact_email,
    }, Math.floor(Math.random() * 1000));
    setSelected({ id: bid.id, prefillEmail: draft });
  }

  const whoLabel = (u) => (u ? assignableUsers.find((p) => p.username === u)?.displayName || u : "unassigned");

  function handleChanged() {
    load();
    onNotificationsChanged?.();
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        {access?.can?.all_followups === false ? (
          <span className="field-help">Showing the follow-ups assigned to you.</span>
        ) : (
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" }}>
            <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
            My bids only
          </label>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" }}>
          <input type="checkbox" checked={upcoming} onChange={(e) => setUpcoming(e.target.checked)} />
          Include bids not due yet
        </label>
        <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>{loading ? "↻ …" : "↻ Refresh"}</button>
      </div>
      {help.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="card-title">Colleagues asked you to try these clients</div>
          {help.map((h) => (
            <div key={h.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border-color)" }}>
              <div>
                <div className="row-primary">{h.project_name}</div>
                <div className="row-secondary">{h.company_name || "—"} · from {h.from_user}{h.note ? ` — ${h.note}` : ""}</div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-accent btn-sm" onClick={() => setSelected({ id: h.bid_id, prefillEmail: null })}>Open</button>
                <button className="btn btn-ghost btn-sm" onClick={() => api.resolveHelp(h.id, "dismissed").then(handleChanged)}>Not needed</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {loading && bids.length === 0 && <Loading />}
      {!loading && bids.length === 0 && !error && (
        <div className="empty-state">Nothing due right now — every open bid has a future follow-up date.</div>
      )}
      <div className="row-list">
        {bids.map((bid) => {
          const overdue = daysOverdue(bid.next_action_date);
          return (
            <div className="row-item" key={bid.id} style={{ gridTemplateColumns: "1.6fr 130px 120px 120px 140px", cursor: "default" }}>
              <div>
                <div className="row-primary">
                  {(bid.priority || bid.company_hot_lead) && <span className="hot-lead-flame">🔥 </span>}
                  {bid.project_name}
                  {bid.chase_slowed && <span className="row-secondary"> · slowed</span>}
                  {bid.estimating_hold && <span className="row-secondary"> · new</span>}
                </div>
                <div className="row-secondary">
                  {bid.company_name || "—"}
                  {bid.procore_bid_board_id && (
                    <a
                      href={`https://us02.procore.com/webclients/host/companies/562949953508586/tools/bid-board/project/${bid.procore_bid_board_id}/details`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ marginLeft: 8, color: "var(--accent)" }}
                    >
                      ↗ Procore
                    </a>
                  )}
                </div>
              </div>
              <div className="row-secondary">{STAGE_LABELS[bid.stage]}</div>
              <div className="row-secondary">{whoLabel(bid.owner_username || bid.estimator_username)}</div>
              <div className="row-secondary" style={{ color: overdue === null ? "var(--text-tertiary)" : overdue > 0 ? "var(--red)" : "var(--yellow, #c9a227)" }}>
                {overdue === null ? "never set" : overdue > 0 ? `${overdue} day${overdue === 1 ? "" : "s"} overdue` : "due today"}
              </div>
              <button className="btn btn-accent btn-sm" onClick={() => openFollowUp(bid)}>Follow up →</button>
            </div>
          );
        })}
      </div>
      {selected && (
        <BidDetail
          id={selected.id}
          user={user}
          assignableUsers={assignableUsers}
          can={access?.can}
          prefillEmail={selected.prefillEmail}
          onClose={() => setSelected(null)}
          onChanged={handleChanged}
        />
      )}
    </>
  );
}
