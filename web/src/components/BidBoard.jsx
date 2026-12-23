import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { BOARD_STAGES, NOT_PROCORE_BUCKETS, STAGE_LABELS, STAGE_MOVES_ENABLED, STAGE_REQUIREMENTS } from "../stages.js";
import { flagLabel, flagOf } from "../flags.js";
import BidDetail from "./BidDetail.jsx";

// A follow-up date is a plain calendar day (no time), shown like "Dec 9". The server sends it as a
// timestamp at midnight UTC, so only the date part is used, and it is placed at midday so no time
// zone can move it to another day.
const fmtDay = (d) => new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });

const CLOSED = ["complete", "lost", "no_bid"];
// Archived in Procore while still open, and not yet taken off the pipeline here. The server uses the same test.
const archivedToMatch = (b) => b.source_archived && !b.archive_matched_at && !CLOSED.includes(b.stage);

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
  // Bids old enough for the next bucket, and whether the daily run that moves them is on.
  const [aging, setAging] = useState(null);
  const [agingOpen, setAgingOpen] = useState(false);
  const [agingBusy, setAgingBusy] = useState(false);
  async function toggleAgeing() {
    const on = !aging.enabled;
    if (on && !window.confirm(`Turn on automatic moves?\n\nEvery morning CRM will move bids that are old enough to their next bucket, in Procore and in CRM. ${aging.items.length} would move at the next run.`)) return;
    setAgingBusy(true);
    try { await api.setAgeing(on); setAging(await api.agingPreview()); } catch (e) { setError(e.message); }
    setAgingBusy(false);
  }

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api.listBids().then((data) => setBids(data.bids || [])).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (can?.move_stages) api.agingPreview().then(setAging).catch(() => {});
  }, [can?.move_stages]);

  // No Bid is never a pipeline column (Ben, 2026-12-16): we declined the chance to bid. Those are counted on the SCOUT page.
  const columns = showClosed ? [...BOARD_STAGES, "complete", "lost"] : BOARD_STAGES;

  function handleChanged() {
    load();
    onNotificationsChanged?.();
  }

  const q = search.trim().toLowerCase();
  const visible = useMemo(
    () => bids.filter((b) => !(b.archive_matched_at && !CLOSED.includes(b.stage))).filter((b) => !q || (b.project_name || "").toLowerCase().includes(q) || (b.company_name || "").toLowerCase().includes(q)),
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

  // Matches Procore: takes archived bids off the pipeline. One bid is checked with Procore first.
  const archived = bids.filter(archivedToMatch);
  const [matching, setMatching] = useState(null); // a bid id, or "all"
  async function matchArchived(ids, key) {
    if (key === "all" && !window.confirm(`Take ${ids.length} archived bids off the pipeline?\n\nThey are archived in Procore already. Nothing changes in Procore, and a bid comes back here if someone brings it back there.`)) return;
    setMatching(key);
    setError(null);
    try { await api.matchArchived(ids); handleChanged(); } catch (e) { setError(e.data?.detail || e.message); }
    setMatching(null);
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
            Show closed columns
          </label>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>{loading ? "↻ …" : "↻ Refresh"}</button>
      </div>
      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {canMove && archived.length > 0 && (
        <div className="card" style={{ marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div><strong>{archived.length}</strong> bid{archived.length === 1 ? " is" : "s are"} archived in Procore but still on this page.</div>
          <button className="btn btn-ghost btn-sm" disabled={Boolean(matching)} onClick={() => matchArchived(archived.map((b) => b.id), "all")}>{matching === "all" ? "…" : "Take them all off"}</button>
        </div>
      )}
      {aging && (aging.items.length > 0 || aging.last_run || can?.admin === true) && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div>
              <strong>{aging.items.length}</strong> bid{aging.items.length === 1 ? " is" : "s are"} due to move.
              <span className="field-help" style={{ marginLeft: 8 }}>
                {aging.enabled ? "Automatic moves are on: they go every morning." : "Automatic moves are off."}
                {aging.last_run ? ` Last run ${fmtDay(new Date(aging.last_run.at).toLocaleDateString("en-CA"))}: ${aging.last_run.moved.length} moved${aging.last_run.failed.length ? `, ${aging.last_run.failed.length} failed` : ""}.` : ""}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {can?.admin === true && <button className="btn btn-ghost btn-sm" disabled={agingBusy} onClick={toggleAgeing}>{aging.enabled ? "Turn off" : "Turn on"}</button>}
              <button className="btn btn-ghost btn-sm" onClick={() => setAgingOpen((o) => !o)}>{agingOpen ? "Hide" : "Show"}</button>
            </div>
          </div>
          {agingOpen && (
            <>
              <table className="data-table" style={{ marginTop: 10 }}>
                <thead><tr><th>Bid</th><th>Now</th><th>Moves to</th><th className="num">Days</th><th>Why</th></tr></thead>
                <tbody>
                  {aging.items.map((it) => (
                    <tr key={it.id} style={{ cursor: "pointer" }} onClick={() => setSelectedId(it.id)}>
                      <td>{it.project_name}<div className="row-secondary">{it.company_name || "—"}</div></td>
                      <td>{STAGE_LABELS[it.from]}</td>
                      <td>{STAGE_LABELS[it.to]}</td>
                      <td className="num">{it.days}</td>
                      <td className="row-secondary">{it.why || it.basis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {aging.last_run?.failed.length > 0 && (
                <div className="field-help" style={{ marginTop: 8, color: "var(--red)" }}>
                  {aging.last_run.failed.map((f) => <div key={f.id}>{f.name}: {f.why}</div>)}
                </div>
              )}
              <div className="field-help" style={{ marginTop: 8 }}>
                After its 30 days in Submitted, a Tier A bid, or a priority client's bid marked Priority, goes to Watch List instead, once. For the rest, the clock starts at submission: at 30 days a bid moves to Active (30-60 days), at 60 to Active (60-90+ days), at 120 to On Hold (120 days+), where it stays until moved by hand. A bid someone moves back gets a full stay in that bucket first.
                {aging.unknown_age > 0 ? ` ${aging.unknown_age} bids have no age yet (they fill in on the next scan).` : ""}
              </div>
            </>
          )}
        </div>
      )}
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
                {stageBids.map((bid, i) => {
                  const flag = CLOSED.includes(bid.stage) ? null : flagOf(bid);
                  return (
                  <div
                    {...(i === 0 ? { "data-einbau-card": "", "data-einbau-web": "br" } : {})}
                    style={flag ? { "--fl": flag.rgb } : undefined}
                    className={`pipeline-card${flag ? " flagged" : ""}${flag?.important ? " important" : ""}${draggingId === bid.id ? " dragging" : ""}`}
                    key={bid.id}
                    draggable={canMove}
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", bid.id); setDraggingId(bid.id); }}
                    onDragEnd={() => { setDraggingId(null); setDragOverStage(null); }}
                    onClick={() => setSelectedId(bid.id)}
                  >
                    <div className="pipeline-card-title">
                      {bid.stage === "delayed" && <span className="hot-lead-flame" title="On Watch List">🔥 </span>}
                      {bid.project_name}
                    </div>
                    {flag && !flag.plain && flag.key !== "hot" && <div className="pipeline-flag">{flagLabel(bid)}</div>}
                    <div className="pipeline-card-company">{bid.company_name || "—"}{bid.company_hot_lead && bid.client_priority !== false ? " · priority client" : ""}</div>
                    {["missing", "not_in_directory"].includes(bid.procore_contact_state) && ["estimating", "bid_submitted", "accepted", "in_progress", "delayed"].includes(bid.stage) && (
                      <div style={{ fontSize: 10, color: "var(--yellow)", marginBottom: 4 }} title="Follow-ups need a primary contact who is a person in the Procore directory">
                        ⚠ {bid.procore_contact_state === "missing" ? "No primary contact" : "Contact not in directory"}
                      </div>
                    )}
                    {bid.client_award_status === "awarded" && !["complete", "lost", "no_bid"].includes(bid.stage) && (
                      <div style={{ fontSize: 10, color: "var(--accent)", marginBottom: 4 }} title="The client has told us the project is awarded">Client awarded</div>
                    )}
                    {bid.company_unlinked && (
                      <div style={{ fontSize: 10, color: "var(--yellow)", marginBottom: 4 }} title="This bid's company isn't tied to a company in the directory (no NetSuite or Procore number)">
                        ⚠ Company not linked
                      </div>
                    )}
                    {archivedToMatch(bid) && (
                      <div className="pipeline-archived">
                        <span title="Someone archived this bid in Procore while it was still open">🗄 Archived in Procore</span>
                        {canMove && <button type="button" className="btn btn-ghost" disabled={Boolean(matching)} title="Checks Procore now, then takes this bid off the pipeline" onClick={(e) => { e.stopPropagation(); matchArchived([bid.id], bid.id); }}>{matching === bid.id ? "…" : "Match Procore"}</button>}
                      </div>
                    )}
                    <div className="pipeline-card-meta">
                      <span>{bid.scout_tier ? `Tier ${bid.scout_tier}` : ""}</span>
                      <span title="The day the next follow-up on this bid is due">{bid.next_action_date ? `Follow-up: ${fmtDay(bid.next_action_date)}` : ""}</span>
                    </div>
                  </div>
                  );
                })}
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
