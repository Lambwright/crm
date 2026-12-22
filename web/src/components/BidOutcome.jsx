import { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api.js";

// Did the client win the project, and if so did they pick Einbau? Used on the follow-up list and in the bid pop-out.
export const AWARD_LABELS = { unknown: "Unknown", no_decision: "No decision", awarded: "Awarded", not_awarded: "Not awarded" };
// "No decision" is no longer offered: the "Still waiting" flag covers it (Ben, 2026-12-22). A bid that already has it still shows it.
const choices = (current) => Object.entries(AWARD_LABELS).filter(([k]) => k !== "no_decision" || current === k);
const errorText = (e) => e.data?.detail || e.data?.error || e.message;

// "Awarded" puts the bid on the priority schedule; "Not awarded" moves it to Lost (CNA) in Procore and CRM.
export function AwardSelect({ bid, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function pick(next) {
    if (next === "not_awarded" && !window.confirm("Mark this bid Client not awarded?\n\nIt moves to Lost (CNA) in Procore and in CRM. It is not archived.")) return;
    setBusy(true);
    setError(null);
    try { await api.setAwardStatus(bid.id, next); await onDone?.(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <select aria-label="Client award status" value={bid.client_award_status || "unknown"} disabled={busy} onChange={(e) => pick(e.target.value)}>
        {choices(bid.client_award_status).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      {error && <div className="control-error">{error}</div>}
    </>
  );
}

// The client went with someone else: the reason is required, then the bid moves to Lost (ENA).
export function EinbauNotAwarded({ bid, onDone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reasons, setReasons] = useState([]);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState(null); // "+ New reason": { label, description, confirmed, error }

  function show() {
    setOpen(true); setError(null); setReasonId(""); setNote(""); setFresh(null);
    api.lostReasons().then((r) => setReasons((r.reasons || []).filter((x) => x.active))).catch((e) => setError(errorText(e)));
  }
  async function addReason() {
    try {
      const r = await api.addLostReason(fresh.label.trim(), fresh.description.trim());
      setReasons((list) => (list.some((x) => x.id === r.reason.id) ? list : [...list.filter((x) => x.label !== "Other"), r.reason, ...list.filter((x) => x.label === "Other")]));
      setReasonId(r.reason.id);
      setFresh(null);
    } catch (e) { setFresh((n) => n && { ...n, error: errorText(e) }); }
  }
  async function save() {
    setBusy(true);
    setError(null);
    try { await api.einbauNotAwarded(bid.id, reasonId, note); setOpen(false); await onDone?.(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={show} title="The client awarded the project, but not to Einbau. Moves the bid to Lost (ENA).">Einbau not awarded</button>
      {open && createPortal(
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-label="Einbau not awarded">
            <div className="card-title">Einbau not awarded</div>
            <div style={{ marginBottom: 8 }}>{bid.project_name}</div>
            <div className="field-help" style={{ marginBottom: 12 }}>The client awarded the project, but not to Einbau. This moves the bid to Lost (ENA) in Procore and in CRM. It is not archived.</div>
            <div className="field" style={{ marginBottom: 10 }}>
              <label>Why didn't Einbau get it? (required)</label>
              <select aria-label="Reason" value={fresh ? "__new__" : reasonId} onChange={(e) => { if (e.target.value === "__new__") setFresh({ label: "", description: "", confirmed: false, error: null }); else { setFresh(null); setReasonId(e.target.value); } }}>
                <option value="">Pick a reason…</option>
                {reasons.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                <option value="__new__">+ New reason…</option>
              </select>
            </div>
            {fresh ? (
              <div className="card" style={{ background: "var(--bg-page)" }}>
                <div className="card-title">New loss reason</div>
                <div className="field-help" style={{ marginBottom: 10 }}>Reasons are counted on the dashboard, so please use an existing one if it is close. Already on the list: {reasons.map((r) => r.label).join(" · ")}</div>
                <div className="field" style={{ marginBottom: 8 }}>
                  <label>Short name (required)</label>
                  <input value={fresh.label} maxLength={80} onChange={(e) => setFresh((n) => ({ ...n, label: e.target.value }))} />
                </div>
                <div className="field" style={{ marginBottom: 8 }}>
                  <label>When should it be used, and why doesn't an existing reason fit? (required)</label>
                  <textarea rows={3} value={fresh.description} maxLength={300} onChange={(e) => setFresh((n) => ({ ...n, description: e.target.value }))} />
                </div>
                <label style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 10 }}>
                  <input type="checkbox" checked={fresh.confirmed} onChange={(e) => setFresh((n) => ({ ...n, confirmed: e.target.checked }))} /> I checked the list and none of these fit
                </label>
                {fresh.error && <div className="control-error">{fresh.error}</div>}
                <div className="modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setFresh(null)}>Back</button>
                  <button type="button" className="btn btn-accent" disabled={!fresh.confirmed || fresh.label.trim().length < 3 || fresh.description.trim().length < 10} onClick={addReason}>Add to list</button>
                </div>
              </div>
            ) : (<>
              <div className="field">
                <label>Anything to add? (optional)</label>
                <textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. They went about 8% lower with their usual supplier" />
              </div>
              {error && <div className="control-error">{error}</div>}
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
                <button type="button" className="btn btn-accent" disabled={busy || !reasonId} onClick={save}>{busy ? "Moving in Procore…" : "Mark Einbau not awarded"}</button>
              </div>
            </>)}
          </div>
        </div>, document.body)}
    </>
  );
}
