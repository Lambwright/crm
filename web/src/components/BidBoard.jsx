import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { BOARD_STAGES, NOT_PROCORE_BUCKETS, STAGE_LABELS, STAGE_MOVES_ENABLED, STAGE_REQUIREMENTS } from "../stages.js";
import BidDetail from "./BidDetail.jsx";

// A follow-up date is a plain calendar day (no time), shown like "Dec 9". The server sends it as a
// timestamp at midnight UTC, so only the date part is used, and it is placed at midday so no time
// zone can move it to another day.
const fmtDay = (d) => new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });

const SORTS = {
  updated: { label: "Recently updated", cmp: (a, b) => new Date(b.updated_at) - new Date(a.updated_at) },
  next_action: { label: "Follow-up date", cmp: (a, b) => (a.next_action_date || "9999").localeCompare(b.next_action_date || "9999") },
  value: { label: "Value (high-low)", cmp: (a, b) => (b.estimated_value || 0) - (a.estimated_value || 0) },
  due: { label: "Bid due date", cmp: (a, b) => (a.bid_due_date || "9999").localeCompare(b.bid_due_date || "9999") },
  name: { label: "Project name", cmp: (a, b) => (a.project_name || "").localeCompare(b.project_name || "") },
};

export default function BidBoard({ user, access, assignableUsers = [], onNotificationsChanged }) {
  const can = access?.can;
  const canMove = STAGE_MOVES_ENABLED && (can?.move_stages ?? true); // cosmetic; the worker enforces it
  const [bids, setBids] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [gatedMove, setGatedMove] = useState(null); // { id, toStage } — a drop that needs required fields first
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState("updated");
  const [dragOverStage, setDragOverStage] = useState(null);
  const [draggingId, setDraggingId] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api.listBids().then((data) => setBids(data.bids || [])).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const columns = showClosed ? [...BOARD_STAGES, "complete", "lost", "no_bid"] : BOARD_STAGES;

  function handleChanged() {
    load();
    onNotificationsChanged?.();
  }

  const q = search.trim().toLowerCase();
  const visible = useMemo(
    () => bids.filter((b) => !q || (b.project_name || "").toLowerCase().includes(q) || (b.company_name || "").toLowerCase().includes(q)),
    [bids, q]
  );

  // Bids with real CRM-side activity lead their column (see worker's
  // has_activity), sorted among themselves the same way as the rest —
  // "touched recently" isn't a sort key of its own, it's a grouping on top of
  // whichever sort is picked.
  function bidsForColumn(stage) {
    const stageBids = visible.filter((b) => b.stage === stage);
    const cmp = SORTS[sortKey].cmp;
    const active = stageBids.filter((b) => b.has_activity).sort(cmp);
    const rest = stageBids.filter((b) => !b.has_activity).sort(cmp);
    return [...active, ...rest];
  }

  async function handleDrop(toStage) {
    setDragOverStage(null);
    const bidId = draggingId;
    setDraggingId(null);
    if (!bidId || !canMove) return;
    const bid = bids.find((b) => b.id === bidId);
    if (!bid || bid.stage === toStage) return;
    if (bid.procore_bid_board_id && NOT_PROCORE_BUCKETS.includes(toStage)) {
      setError(toStage === "invitation" ? "Procore doesn't let a bid be moved into Invitation." : `${STAGE_LABELS[toStage]} isn't a Procore bucket, so a bid on the Bid Board can't be moved there.`);
      return;
    }

    const reqs = STAGE_REQUIREMENTS[toStage] || [];
    if (reqs.length > 0) {
      // Can't collect required fields mid-drag — open the bid pointed at the
      // target stage instead of silently failing the move.
      setGatedMove({ id: bidId, toStage });
      return;
    }
    try {
      setError(null);
      await api.moveBidStage(bidId, toStage, {});
      load();
    } catch (e) {
      setError(e.data?.detail || e.message);
    }
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <input
            placeholder="Search project or company…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 220 }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" }}>
            Sort
            <select value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
              {Object.entries(SORTS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" }}>
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
            Show closed / no-bid columns
          </label>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>{loading ? "↻ …" : "↻ Refresh"}</button>
      </div>
      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      <div className="pipeline-board">
        {columns.map((stage) => {
          const stageBids = bidsForColumn(stage);
          return (
            <div className="pipeline-column" key={stage}>
              <div className="pipeline-column-head">
                <span>{STAGE_LABELS[stage]}</span>
                <span>{stageBids.length}</span>
              </div>
              <div
                className={`pipeline-column-drop-zone${dragOverStage === stage ? " drag-over" : ""}`}
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
                onDragOver={(e) => { e.preventDefault(); if (dragOverStage !== stage) setDragOverStage(stage); }}
                onDragLeave={() => setDragOverStage((s) => (s === stage ? null : s))}
                onDrop={(e) => { e.preventDefault(); handleDrop(stage); }}
              >
                {stageBids.map((bid) => (
                  <div
                    className={`pipeline-card${draggingId === bid.id ? " dragging" : ""}`}
                    key={bid.id}
                    draggable={canMove}
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", bid.id); setDraggingId(bid.id); }}
                    onDragEnd={() => { setDraggingId(null); setDragOverStage(null); }}
                    onClick={() => setSelectedId(bid.id)}
                  >
                    <div className="pipeline-card-title">
                      {bid.company_hot_lead && <span className="hot-lead-flame">🔥 </span>}
                      {bid.project_name}
                    </div>
                    <div className="pipeline-card-company">{bid.company_name || "—"}</div>
                    {bid.client_award_status === "awarded" && !["complete", "lost", "no_bid"].includes(bid.stage) && (
                      <div style={{ fontSize: 10, color: "var(--accent)", marginBottom: 4 }} title="The client has told us the project is awarded">Client awarded</div>
                    )}
                    {bid.company_unlinked && (
                      <div style={{ fontSize: 10, color: "var(--yellow)", marginBottom: 4 }} title="This bid's company isn't tied to a company in the directory (no NetSuite or Procore number)">
                        ⚠ Company not linked
                      </div>
                    )}
                    {bid.source_archived && (
                      <div style={{ fontSize: 10, color: "var(--yellow)", marginBottom: 4 }} title="Archived in Procore but still open here — needs a manual close-out">
                        🗄 Archived in Procore, still open here
                      </div>
                    )}
                    <div className="pipeline-card-meta">
                      <span>{bid.scout_tier ? `Tier ${bid.scout_tier}` : ""}</span>
                      <span title="The day the next follow-up on this bid is due">{bid.next_action_date ? `Follow-up: ${fmtDay(bid.next_action_date)}` : ""}</span>
                    </div>
                  </div>
                ))}
                {stageBids.length === 0 && <div className="empty-state" style={{ padding: 12, fontSize: 11 }}>—</div>}
              </div>
            </div>
          );
        })}
      </div>
      {selectedId && (
        <BidDetail
          id={selectedId}
          user={user}
          assignableUsers={assignableUsers}
          can={can}
          onClose={() => setSelectedId(null)}
          onChanged={handleChanged}
        />
      )}
      {gatedMove && (
        <BidDetail
          id={gatedMove.id}
          user={user}
          assignableUsers={assignableUsers}
          initialToStage={gatedMove.toStage}
          can={can}
          autoHandoffOnComplete={gatedMove.autoHandoff}
          onClose={() => setGatedMove(null)}
          onChanged={handleChanged}
        />
      )}
    </>
  );
}
