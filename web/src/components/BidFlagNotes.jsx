import { useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { FLAGS } from "../flags.js";

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const errorText = (e) => e.data?.detail || e.data?.error || e.message;

// Picks a bid's flag. "Client will know by a date" also asks for the date; "Awarded, waiting for PO" moves the bid to Watch List.
export function FlagPicker({ bid, onDone }) {
  const [asking, setAsking] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save(flag, day) {
    setBusy(true);
    setError(null);
    try { await api.setBidFlag(bid.id, flag, day); setAsking(false); await onDone?.(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  function pick(flag) {
    setError(null);
    if (flag === "client_date") { setDate(bid.flag_date ? String(bid.flag_date).slice(0, 10) : ""); setAsking(true); return; }
    setAsking(false);
    if (flag === "awaiting_po" && bid.stage !== "delayed" && !window.confirm("Flag as awarded, waiting for PO?\n\nThe bid moves to Watch List in Procore and in CRM. It is not marked Awarded, and no project is created.")) return;
    save(flag || null);
  }
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select aria-label="Flag" value={asking ? "client_date" : bid.flag || ""} disabled={busy} onChange={(e) => pick(e.target.value)}>
          <option value="">No flag</option>
          {FLAGS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        {!asking && bid.flag === "client_date" && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => pick("client_date")}>Change date</button>}
        {asking && (<>
          <input type="date" aria-label="Date the client gave" min={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn btn-accent btn-sm" disabled={busy || !date} onClick={() => save("client_date", date)}>Save date</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
        </>)}
        {busy && <span className="row-secondary">Saving…</span>}
      </div>
      {asking && <div className="field-help" style={{ marginTop: 4 }}>This becomes the follow-up date and stays put when other contacts are logged before then.</div>}
      {error && <div style={{ color: "var(--red)", marginTop: 4, fontSize: 12 }}>{error}</div>}
    </div>
  );
}

// One note in its own box. A long one (a pasted email, say) shows its first lines until it is opened.
function Note({ children, meta }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const body = useRef(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (open || !el) return undefined;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [children, open]);
  return (
    <div className="note-box">
      <div className="note-meta">{meta}</div>
      <div ref={body} className={"note-body" + (open ? "" : " clamped")}>{children}</div>
      {long && <button type="button" className="link-btn note-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Show less" : "Show more"}</button>}
    </div>
  );
}

// Notes on the bid, shared with the notes on the Procore bid.
export function BidNotes({ bid, notes, onSaved }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [all, setAll] = useState(false);
  async function add() {
    setBusy(true);
    setError(null);
    try { const r = await api.addBidNote(bid.id, text.trim()); setText(""); await onSaved?.(r.notes); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const shown = all ? notes : notes.slice(0, 5);
  return (
    <div>
      <div className="card-title" style={{ marginBottom: 6 }}>Notes</div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 8 }}>
        <textarea aria-label="New note" className="note-input" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did the client say?" />
        <button className="btn btn-accent btn-sm" disabled={busy || text.trim().length < 2} onClick={add}>{busy ? "Saving…" : "Add note"}</button>
      </div>
      {error && <div style={{ color: "var(--red)", marginBottom: 8, fontSize: 12 }}>{error}</div>}
      {!notes.length && <div className="field-help">{bid.procore_bid_board_id ? "No notes yet. Notes added here also go on the Procore bid." : "No notes yet."}</div>}
      {shown.map((n) => (
        <Note key={n.id} meta={<>
          <strong>{n.source === "procore" ? "Written in Procore" : n.author_name || n.author}</strong> · {new Date(n.created_at).toLocaleDateString("en-CA")}
          {n.source === "crm" && n.procore_state === "pending" && bid.procore_bid_board_id ? <span title={n.procore_error || ""}> · not on the Procore bid yet, CRM will keep trying</span> : null}
        </>}>{n.body}</Note>
      ))}
      {notes.length > 5 && <button className="btn btn-ghost btn-sm" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${notes.length} notes`}</button>}
    </div>
  );
}
