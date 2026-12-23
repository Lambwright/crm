import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { STAGE_LABELS } from "../stages.js";
import { FLAGS, HOT, flagLabel, flagOf } from "../flags.js";
import { BIG_VALUE, CONTACT_OPTIONS, DEFAULT_FILTERS, DEFAULT_SORT, DUE_OPTIONS, SORTS, applyFilters, contactOf, dayStr, daysBetween, describeFilters, exportFollowups, localDay, locationOf, ownerOf, sortBids, valueOf } from "../followupList.js";
import { saveBlob } from "../xlsx.js";
import { buildFollowUpDraft } from "../followupTemplates.js";
import BidDetail from "./BidDetail.jsx";
import { BidNotes, FlagPicker } from "./BidFlagNotes.jsx";
import { AWARD_LABELS, AwardSelect, EinbauNotAwarded } from "./BidOutcome.jsx";
import { ExportMenu, Field, FilterToggle, MultiSelect } from "./Filters.jsx";
import PrintFollowups from "./PrintFollowups.jsx";
import Loading from "./Loading.jsx";

const money = (v) => v.toLocaleString("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 });
const FLAG_OPTIONS = [["none", "No flag"], ...[HOT, ...FLAGS].map((f) => [f.key, f.label])];
const flagName = (k) => FLAG_OPTIONS.find(([v]) => v === k)?.[1] || k;
const shortDay = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : null);
const CONTACT = { email: "Email", call: "Call", meeting: "Meeting", text: "Text", other: "Contact" };
const SUGGEST_AFTER = 3; // unanswered contacts before "Not hearing back" is suggested

// The filters and sort are remembered in this browser, so the list opens the way it was left.
const savedKey = (user) => "crm_followup_list:" + user.username;
function savedSetup(user) {
  try {
    const x = JSON.parse(localStorage.getItem(savedKey(user)));
    // Only what still has the right shape is taken.
    const filters = Object.fromEntries(Object.entries(DEFAULT_FILTERS).map(([k, d]) => [k, Array.isArray(d) ? (Array.isArray(x?.filters?.[k]) ? x.filters[k] : d) : typeof x?.filters?.[k] === "string" ? x.filters[k] : d]));
    return { filters, sort: SORTS[x?.sort?.key] ? x.sort : DEFAULT_SORT };
  } catch { return { filters: DEFAULT_FILTERS, sort: DEFAULT_SORT }; }
}

export default function Followups({ user, access, assignableUsers = [], onNotificationsChanged }) {
  const [bids, setBids] = useState(null);
  const [help, setHelp] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const seesAll = access?.can?.all_followups !== false;
  const [{ filters, sort }, setSetup] = useState(() => savedSetup(user));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [printing, setPrinting] = useState(null); // null | "landscape" | "portrait"
  const [openId, setOpenId] = useState(null);
  const [selected, setSelected] = useState(null); // { id, prefillEmail, tab }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { const data = await api.listFollowups(false, true); setBids(data.bids || []); setHelp(data.help || []); } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const change = (patch) => setSetup((cur) => {
    const next = { ...cur, ...patch };
    try { localStorage.setItem(savedKey(user), JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });
  const set = (key, value) => change({ filters: { ...filters, [key]: value } });
  const reset = () => change({ filters: DEFAULT_FILTERS });
  const toggleSort = (key) => change({ sort: sort.key === key ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: SORTS[key].first } });

  const today = localDay(Date.now());
  const nameOf = useCallback((u) => assignableUsers.find((p) => p.username === u)?.displayName || u, [assignableUsers]);
  // Someone who only gets their own bids has no owner to filter by. By default the list opens on your own bids, if you have any.
  const ownsAny = useMemo(() => (bids || []).some((b) => ownerOf(b) === user.username), [bids, user.username]);
  const owner = !seesAll ? "" : filters.owner ?? (ownsAny ? "me" : "");
  const active = useMemo(() => ({ ...filters, owner }), [filters, owner]);
  const shown = useMemo(() => sortBids(applyFilters(bids || [], active, { me: user.username, today }), sort, nameOf), [bids, active, sort, nameOf, user.username, today]);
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
  const applied = describeFilters(active, { nameOf, flagName, money });
  const sortLabel = `${SORTS[sort.key].label}, ${sort.key === "value" ? (sort.dir === "asc" ? "low to high" : "high to low") : ["name", "client", "owner"].includes(sort.key) ? (sort.dir === "asc" ? "A to Z" : "Z to A") : sort.dir === "asc" ? "oldest first" : "newest first"}`;
  const totalText = `${money(total)} total${noValue ? `, ${noValue} with no value` : ""}`;

  function exportExcel() {
    const about = [
      ["Exported", new Date().toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })],
      ["Exported by", user.displayName || user.username],
      ["Bids", `${shown.length} (${totalText})`],
      ...(applied.length ? applied : [["Filters", "None"]]),
      ["Sorted by", sortLabel],
    ];
    saveBlob(exportFollowups(shown, { nameOf, about }), `CRM - Bid follow-up - ${today}.xlsx`);
  }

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
      <div className="top-bar">
        <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} applied={applied} onClear={reset} />
        <div className="top-actions">
          <ExportMenu disabled={loading || !shown.length || Boolean(printing)} onExcel={exportExcel} onPdf={setPrinting} />
          <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>{loading ? "Loading…" : "Reload"}</button>
        </div>
      </div>
      {filtersOpen && (
        <div className="card filter-panel" id="filter-panel">
          <input className="filter-search" placeholder="Search project, customer or note" aria-label="Search project, customer or note" value={filters.q} onChange={(e) => set("q", e.target.value)} />
          <div className="filter-grid">
            {seesAll && (
              <Field label="Owner" tip="Who follows up on the bid. The page opens on your own bids, if you have any.">
                <select aria-label="Owner" value={owner} onChange={(e) => set("owner", e.target.value)}>
                  <option value="">Everyone's bids</option>
                  <option value="me">My bids</option>
                  <option value="none">Unassigned</option>
                  {options.owners.map((o) => <option key={o} value={o}>{nameOf(o)}</option>)}
                </select>
              </Field>
            )}
            <Field label="Customer" tip="The company the bid is for. Pick as many as you like.">
              <MultiSelect label="Customer" many="customers" allLabel="All customers" options={options.companies.map((c) => [c, c])} selected={filters.company} onChange={(v) => set("company", v)} />
            </Field>
            <Field label="Location" tip="The province at the start of the project's name, or the customer's own province if the name has none.">
              <MultiSelect label="Location" many="locations" allLabel="All locations" options={options.locations.map((l) => [l, l])} selected={filters.location} onChange={(v) => set("location", v)} />
            </Field>
            <Field label="Status" tip="The bid's status on the Procore Bid Board.">
              <MultiSelect label="Status" many="statuses" allLabel="All statuses" options={options.stages.map((s) => [s, STAGE_LABELS[s]])} selected={filters.stage} onChange={(v) => set("stage", v)} />
            </Field>
            <Field label="Flag" tip="The flag that colours the card. Hot client shows by itself when a bid has no flag of its own.">
              <MultiSelect label="Flag" many="flags" allLabel="All" options={FLAG_OPTIONS} selected={filters.flag} onChange={(v) => set("flag", v)} />
            </Field>
            <Field label="Value" tip="Bids with no value are left out when either box is filled.">
              <span className="filter-range">
                <input aria-label="Lowest value" type="number" min="0" step="1000" placeholder="From $" value={filters.min} onChange={(e) => set("min", e.target.value)} />
                <input aria-label="Highest value" type="number" min="0" step="1000" placeholder="To $" value={filters.max} onChange={(e) => set("max", e.target.value)} />
              </span>
            </Field>
            <Field label="Next follow-up" tip="When the next follow-up is due.">
              <select aria-label="Next follow-up" value={filters.due} onChange={(e) => set("due", e.target.value)}>
                <option value="">All</option>
                {DUE_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </Field>
            <Field label="Last contact" tip="The last email, call or meeting logged. The day ranges include bids nobody has contacted.">
              <select aria-label="Last contact" value={filters.contact} onChange={(e) => set("contact", e.target.value)}>
                <option value="">All</option>
                {CONTACT_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </Field>
          </div>
        </div>
      )}

      <div className="fu-count">
        <strong>{shown.length} bid{shown.length === 1 ? "" : "s"}</strong> <span className="row-secondary">{totalText}{seesAll ? "" : " · assigned to you"}</span>
      </div>

      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {!bids && !error && <Loading />}
      {bids && !shown.length && !error && <div className="empty-state">{applied.length ? "No bids match these filters." : "No open bids to follow up."}</div>}
      {shown.length > 0 && (
        <div className="table-shell" data-einbau-card="" data-einbau-web="br"><div className="table-wrap table-scroll fu-scroll">
        <div className="fu-grid fu-head">
          <span className="fu-main"><SortBy k="name" sort={sort} onSort={toggleSort} /> <SortBy k="client" sort={sort} onSort={toggleSort} /></span>
          {["value", "email", "call", "due", "owner"].map((k) => <span key={k} className={k === "value" ? "fu-num" : ""}><SortBy k={k} sort={sort} onSort={toggleSort} /></span>)}
          <span />
        </div>
        {shown.map((bid) => (
          <Card key={bid.id} bid={bid} today={today} nameOf={nameOf} open={openId === bid.id} onToggle={() => setOpenId((cur) => (cur === bid.id ? null : bid.id))}
            onChanged={handleChanged} onEmail={() => emailClient(bid)} onCall={() => setSelected({ id: bid.id, tab: "call" })} onOpenBid={() => setSelected({ id: bid.id })} />
        ))}
        </div></div>
      )}
      {printing && (
        <PrintFollowups orientation={printing} title={`CRM - Bid follow-up - ${today}`} bids={shown} applied={applied} sortLabel={sortLabel} total={totalText} nameOf={nameOf} money={money} onDone={() => setPrinting(null)} />
      )}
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

function SortBy({ k, sort, onSort }) {
  const on = sort.key === k;
  return (
    <button type="button" className={"th-sort" + (on ? " is-on" : "")} aria-label={`Sort by ${SORTS[k].label.toLowerCase()}${on ? (sort.dir === "asc" ? ", now ascending" : ", now descending") : ""}`} onClick={() => onSort(k)}>
      {SORTS[k].label}{on ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
    </button>
  );
}

function Card({ bid, today, nameOf, open, onToggle, onChanged, onEmail, onCall, onOpenBid }) {
  const flag = flagOf(bid);
  const value = valueOf(bid);
  const due = dayStr(bid.next_action_date);
  const late = due ? daysBetween(due, today) : null;
  const owner = ownerOf(bid);
  return (
    <div className={"fu-card" + (flag ? " flagged" : "") + (flag?.important ? " important" : "")} style={flag ? { "--fl": flag.rgb } : undefined}>
      <button type="button" className="fu-row fu-grid" aria-expanded={open} onClick={onToggle}>
        <span className="fu-main" style={{ minWidth: 0 }}>
          <span className="fu-name">{bid.stage === "delayed" ? "🔥 " : ""}{bid.project_name}</span>
          <span className="row-secondary" style={{ display: "block" }}>
            {flag && !flag.plain && <><span className="fu-flag">{flagLabel(bid)}</span> · </>}
            {STAGE_LABELS[bid.stage]} · {bid.company_name || "no client"}
            {(bid.client_award_status || "unknown") !== "unknown" && <> · <span className="fu-award">Client: {AWARD_LABELS[bid.client_award_status].toLowerCase()}</span></>}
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
      <div className="controls fu-controls">
        <div className="control"><span className="kv-label">Flag</span><FlagPicker bid={bid} onDone={() => { load(); return onChanged?.(); }} /></div>
        <div className="control"><span className="kv-label">Client award status</span><AwardSelect bid={bid} onDone={() => { load(); return onChanged?.(); }} /></div>
      </div>
      <div className="fu-actions">
        <button className="btn btn-accent btn-sm" onClick={onEmail}>✉ Follow up by email</button>
        <button className="btn btn-ghost btn-sm" onClick={onCall}>Log a call</button>
        <button className="btn btn-ghost btn-sm" onClick={onOpenBid}>Open bid</button>
        {bid.procore_bid_board_id && (
          <a className="btn btn-ghost btn-sm" style={{ textDecoration: "none" }} target="_blank" rel="noreferrer"
            href={`https://us02.procore.com/webclients/host/companies/562949953508586/tools/bid-board/project/${bid.procore_bid_board_id}/details`}>↗ Procore</a>
        )}
        {suggest && <button className="btn btn-ghost btn-sm" disabled={suggesting} onClick={flagQuiet}>{bid.unanswered} contacts unanswered. Flag as not hearing back?</button>}
        <span className="fu-end"><EinbauNotAwarded bid={bid} onDone={onChanged} /></span>
      </div>
      {error && <div style={{ color: "var(--red)", gridColumn: "1 / -1" }}>{error}</div>}
      <div className="fu-panel">{detail ? <BidNotes bid={bid} notes={detail.notes || []} onSaved={(notes) => { setDetail((d) => ({ ...d, notes })); onChanged?.(); }} /> : <span className="row-secondary">Loading notes…</span>}</div>
      <div className="fu-side">
        <div className="fu-panel">
        <div className="card-title" style={{ marginBottom: 6 }}>Contact</div>
        <div style={{ overflowWrap: "anywhere" }}>{[contact.name, contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact on this bid"}</div>
        </div>
        <div className="fu-panel">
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
    </div>
  );
}
