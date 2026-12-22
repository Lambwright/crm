import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { STAGE_LABELS } from "../stages.js";
import { FLAGS, HOT, flagLabel, flagOf } from "../flags.js";
import { BIG_VALUE, EMPTY_FILTERS, applyFilters, contactOf, dayStr, daysBetween, exportFollowups, localDay, locationOf, ownerOf, valueOf } from "../followupList.js";
import { saveBlob } from "../xlsx.js";
import { buildFollowUpDraft } from "../followupTemplates.js";
import BidDetail from "./BidDetail.jsx";
import { BidNotes, FlagPicker } from "./BidFlagNotes.jsx";
import Loading from "./Loading.jsx";

const money = (v, cents) => v.toLocaleString("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const shortDay = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : null);
const CONTACT = { email: "Email", call: "Call", meeting: "Meeting", text: "Text", other: "Contact" };
const SUGGEST_AFTER = 3; // unanswered contacts before "Not hearing back" is suggested

// The filters are remembered in this browser, so the list opens the way it was left.
const SAVED = "crm_followup_filters";
function savedFilters(user) {
  try { const x = JSON.parse(localStorage.getItem(SAVED + ":" + user.username)); if (x && typeof x === "object") return { ...EMPTY_FILTERS, ...x }; } catch { /* start fresh */ }
  return { ...EMPTY_FILTERS, owner: "me" };
}

export default function Followups({ user, access, assignableUsers = [], onNotificationsChanged }) {
  const [bids, setBids] = useState(null);
  const [help, setHelp] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const seesAll = access?.can?.all_followups !== false;
  const [filters, setFilters] = useState(() => savedFilters(user));
  const [openId, setOpenId] = useState(null);
  const [selected, setSelected] = useState(null); // { id, prefillEmail, tab }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { const data = await api.listFollowups(false, true); setBids(data.bids || []); setHelp(data.help || []); } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (key) => (e) => setFilters((cur) => {
    const next = { ...cur, [key]: e.target.value };
    try { localStorage.setItem(SAVED + ":" + user.username, JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });
  const reset = () => { try { localStorage.removeItem(SAVED + ":" + user.username); } catch { /* nothing saved */ } setFilters({ ...EMPTY_FILTERS }); };

  const today = localDay(Date.now());
  const nameOf = useCallback((u) => assignableUsers.find((p) => p.username === u)?.displayName || u, [assignableUsers]);
  // Someone who only gets their own bids has no owner to filter by.
  const active = useMemo(() => (seesAll ? filters : { ...filters, owner: "" }), [filters, seesAll]);
  const shown = useMemo(() => applyFilters(bids || [], active, { me: user.username, today }), [bids, active, user.username, today]);
  const options = useMemo(() => {
    const uniq = (fn) => [...new Set((bids || []).map(fn).filter(Boolean))];
    return {
      companies: uniq((b) => b.company_name).sort((a, b) => a.localeCompare(b)),
      locations: uniq(locationOf).sort(),
      stages: Object.keys(STAGE_LABELS).filter((s) => (bids || []).some((b) => b.stage === s)),
      owners: uniq(ownerOf).filter((o) => o !== user.username).sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
    };
  }, [bids, nameOf, user.username]);

  const total = shown.reduce((a, b) => a + (valueOf(b) || 0), 0);
  const noValue = shown.filter((b) => valueOf(b) === null).length;
  const filtered = Object.keys(EMPTY_FILTERS).some((k) => k !== "sort" && active[k] !== "");

  function emailClient(bid) {
    const draft = buildFollowUpDraft(bid, { contactFirstName: bid.contact_first_name, contactEmail: bid.contact_email }, Math.floor(Math.random() * 1000));
    setSelected({ id: bid.id, prefillEmail: draft });
  }
  function handleChanged() { load(); onNotificationsChanged?.(); }

  return (
    <>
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
      <div className="fu-filters">
        <input aria-label="Search" placeholder="Project, client or note" value={filters.q} onChange={set("q")} />
        {seesAll && (
          <select aria-label="Owner" value={filters.owner} onChange={set("owner")}>
            <option value="">Everyone's bids</option>
            <option value="me">My bids</option>
            <option value="none">Unassigned</option>
            {options.owners.map((o) => <option key={o} value={o}>{nameOf(o)}</option>)}
          </select>
        )}
        <select aria-label="Customer" value={filters.company} onChange={set("company")}>
          <option value="">All customers</option>
          {options.companies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Location" value={filters.location} onChange={set("location")}>
          <option value="">All locations</option>
          {options.locations.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <select aria-label="Status" value={filters.stage} onChange={set("stage")}>
          <option value="">All statuses</option>
          {options.stages.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </select>
        <select aria-label="Flag" value={filters.flag} onChange={set("flag")}>
          <option value="">Any flag or none</option>
          <option value="none">No flag</option>
          {[HOT, ...FLAGS].map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        <input aria-label="Lowest value" type="number" min="0" step="1000" placeholder="Value from $" value={filters.min} onChange={set("min")} />
        <input aria-label="Highest value" type="number" min="0" step="1000" placeholder="Value up to $" value={filters.max} onChange={set("max")} />
        <select aria-label="Follow-up due" value={filters.due} onChange={set("due")}>
          <option value="">Any follow-up date</option>
          <option value="now">Due or overdue</option>
          <option value="overdue">Overdue</option>
          <option value="week">Due within 7 days</option>
          <option value="none">No date set</option>
        </select>
        <select aria-label="Last contact" value={filters.contact} onChange={set("contact")}>
          <option value="">Any last contact</option>
          <option value="never">Never contacted</option>
          <option value="14">Not in 14 days</option>
          <option value="30">Not in 30 days</option>
          <option value="60">Not in 60 days</option>
        </select>
        <select aria-label="Sort" value={filters.sort} onChange={set("sort")}>
          <option value="due">Sort by follow-up date</option>
          <option value="value">Sort by value</option>
          <option value="client">Sort by customer</option>
          <option value="contact">Sort by oldest contact</option>
        </select>
      </div>

      <div className="fu-bar">
        <span>
          <strong>{shown.length} bid{shown.length === 1 ? "" : "s"}</strong> <span className="row-secondary">{money(total)} total{noValue ? `, ${noValue} with no value` : ""}</span>
          {!seesAll && <span className="row-secondary"> · assigned to you</span>}
        </span>
        <span style={{ display: "flex", gap: 8 }}>
          {filtered && <button className="btn btn-ghost btn-sm" onClick={reset}>Clear filters</button>}
          <button className="btn btn-ghost btn-sm" disabled={!shown.length} onClick={() => saveBlob(exportFollowups(shown, { nameOf }), `Bid follow-up ${today}.xlsx`)}>Export to Excel</button>
          <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>{loading ? "↻ …" : "↻ Reload list"}</button>
        </span>
      </div>

      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {!bids && !error && <Loading />}
      {bids && !shown.length && !error && <div className="empty-state">{filtered ? "No bids match these filters." : "No open bids to follow up."}</div>}
      {shown.length > 0 && (
        <div className="fu-grid fu-head"><span>Project</span><span style={{ textAlign: "right" }}>Value</span><span>Last email</span><span>Last call</span><span>Next follow-up</span><span>Owner</span><span /></div>
      )}
      <div className="row-list">
        {shown.map((bid) => (
          <Card key={bid.id} bid={bid} today={today} nameOf={nameOf} open={openId === bid.id} onToggle={() => setOpenId((cur) => (cur === bid.id ? null : bid.id))}
            onChanged={handleChanged} onEmail={() => emailClient(bid)} onCall={() => setSelected({ id: bid.id, tab: "call" })} onOpenBid={() => setSelected({ id: bid.id })} />
        ))}
      </div>
      {selected && (
        <BidDetail
          id={selected.id}
          user={user}
          assignableUsers={assignableUsers}
          can={access?.can}
          prefillEmail={selected.prefillEmail}
          initialTab={selected.tab}
          onClose={() => setSelected(null)}
          onChanged={handleChanged}
        />
      )}
    </>
  );
}

function Card({ bid, today, nameOf, open, onToggle, onChanged, onEmail, onCall, onOpenBid }) {
  const flag = flagOf(bid);
  const value = valueOf(bid);
  const due = dayStr(bid.next_action_date);
  const late = due ? daysBetween(due, today) : null;
  const owner = ownerOf(bid);
  return (
    <div className={"fu-card" + (flag ? " flagged" : "")} style={flag ? { "--fl": flag.rgb } : undefined}>
      <button type="button" className="fu-row fu-grid" aria-expanded={open} onClick={onToggle}>
        <span className="fu-main" style={{ minWidth: 0 }}>
          <span className="fu-name">{bid.priority && flag?.key !== "hot" ? "🔥 " : ""}{bid.project_name}</span>
          <span className="row-secondary" style={{ display: "block" }}>
            {flag && !flag.plain && <><span className="fu-flag">{flagLabel(bid)}</span> · </>}
            {STAGE_LABELS[bid.stage]} · {bid.company_name || "no client"}
          </span>
          {bid.latest_note && !open && <span className="row-secondary fu-note" style={{ display: "block" }}>“{bid.latest_note}”</span>}
        </span>
        <span className="fu-value" style={value >= BIG_VALUE ? { color: "#8FD67A", fontWeight: 700 } : undefined}><span className="fu-label">Value </span>{value === null ? "—" : money(value)}</span>
        <span><span className="fu-label">Email </span>{shortDay(localDay(bid.last_email_at)) || "—"}</span>
        <span><span className="fu-label">Call </span>{shortDay(localDay(bid.last_call_at)) || "—"}</span>
        <span style={{ color: late > 0 ? "#FF8A8A" : undefined, fontWeight: late >= 0 && late !== null ? 700 : undefined }}>
          <span className="fu-label">Next </span>{late === null ? "not set" : late > 0 ? `${late} day${late === 1 ? "" : "s"} overdue` : late === 0 ? "due today" : shortDay(due)}
        </span>
        <span><span className="fu-label">Owner </span>{owner ? nameOf(owner) : "unassigned"}</span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && <CardBody bid={bid} nameOf={nameOf} onChanged={onChanged} onEmail={onEmail} onCall={onCall} onOpenBid={onOpenBid} />}
    </div>
  );
}

function CardBody({ bid, nameOf, onChanged, onEmail, onCall, onOpenBid }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [suggesting, setSuggesting] = useState(false);
  const load = useCallback(() => api.getBid(bid.id).then(setDetail).catch((e) => setError(e.message)), [bid.id]);
  // Opening a card checks the bid and its notes with Procore; the server allows that once per bid per 10 minutes.
  useEffect(() => {
    let gone = false;
    load();
    api.refreshFromProcore(bid.id).then((r) => { if (!gone && r.checked && r.changed) { load(); onChanged?.(); } }).catch(() => {});
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid.id]);

  const contact = contactOf(bid);
  const emails = detail?.emails || [];
  const suggest = bid.unanswered >= SUGGEST_AFTER && (!bid.flag || bid.flag === "still_waiting");
  async function flagQuiet() {
    setSuggesting(true);
    try { await api.setBidFlag(bid.id, "not_hearing_back"); onChanged?.(); } catch (e) { setError(e.data?.detail || e.message); } finally { setSuggesting(false); }
  }
  return (
    <div className="fu-open">
      <div className="fu-actions">
        <FlagPicker bid={bid} onDone={() => { load(); return onChanged?.(); }} />
        <button className="btn btn-accent btn-sm" onClick={onEmail}>✉ Follow up by email</button>
        <button className="btn btn-ghost btn-sm" onClick={onCall}>Log a call</button>
        <button className="btn btn-ghost btn-sm" onClick={onOpenBid}>Open bid</button>
        {bid.procore_bid_board_id && (
          <a className="btn btn-ghost btn-sm" style={{ textDecoration: "none" }} target="_blank" rel="noreferrer"
            href={`https://us02.procore.com/webclients/host/companies/562949953508586/tools/bid-board/project/${bid.procore_bid_board_id}/details`}>↗ Procore</a>
        )}
        {suggest && <button className="btn btn-ghost btn-sm" disabled={suggesting} onClick={flagQuiet}>{bid.unanswered} contacts unanswered. Flag as not hearing back?</button>}
      </div>
      {error && <div style={{ color: "var(--red)", gridColumn: "1 / -1" }}>{error}</div>}
      <div>{detail ? <BidNotes bid={bid} notes={detail.notes || []} onSaved={(notes) => { setDetail((d) => ({ ...d, notes })); onChanged?.(); }} /> : <span className="row-secondary">Loading notes…</span>}</div>
      <div>
        <div className="card-title" style={{ marginBottom: 6 }}>Contact</div>
        <div style={{ marginBottom: 12, overflowWrap: "anywhere" }}>{[contact.name, contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact on this bid"}</div>
        <div className="card-title" style={{ marginBottom: 6 }}>Contact history</div>
        {detail && !emails.length && <div className="field-help">Nothing logged yet.</div>}
        {emails.slice(0, 6).map((e) => (
          <div key={e.id} className="note">
            <div>{CONTACT[e.contact_type] || "Contact"} {e.direction === "inbound" ? "from the client" : "to the client"} · {shortDay(localDay(e.sent_at))}</div>
            <div className="row-secondary fu-note">{e.contact_type === "email" ? e.subject || "" : e.body || ""}{e.logged_by ? ` (${nameOf(e.logged_by)})` : ""}</div>
          </div>
        ))}
        {emails.length > 6 && <div className="field-help">{emails.length - 6} older, in the full bid.</div>}
      </div>
    </div>
  );
}
