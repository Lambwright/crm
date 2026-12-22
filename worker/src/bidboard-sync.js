// Reading the Procore Bid Board with CRM's own app, cheaply (Ben, 2026-12-15).
//
// What Procore gives us: one list endpoint, ~83 bids a page in a stable oldest-first order (page 1 was
// 82 archived out of 83), no filter and no sort, and one-bid-by-id reads. A full read is therefore ~54
// calls. So the regular read only fetches pages that hold at least one ACTIVE bid (not archived, not
// Awarded or Lost) plus the tail where new bids appear, and a nightly full read refreshes the page map
// and catches anything that landed on a closed page without going through CRM.
//
// Rate rules (see PROCORE-RATE-LIMITS.md): 25 requests in a short window, 600 an hour. A refused call
// (429) is never treated as data: the run stops, remembers when it may try again, and writes nothing
// for the pages it did not get.
import { procoreGet, BID_BOARD_PATH, procoreConfigured } from "./procore.js";

export const CLOSED_STATUSES = new Set(["COMPLETE", "LOST"]);
export const MAX_PAGES = 120;

export const isActiveRecord = (rec) => !rec.archived && !CLOSED_STATUSES.has(String(rec.status || "").toUpperCase());

// A Bid Board record in the shape CRM's reconcile code takes (the same one HANDOFF's push used).
export function toRow(rec) {
  const total = Number(rec?.stats?.total);
  return {
    id: String(rec.id),
    status: rec.status || null,
    archived: Boolean(rec.archived),
    name: rec.name || null,
    customer_name: rec.customer_company?.name || null,
    customer_company_id: rec.customer_company?.id ? String(rec.customer_company.id) : null,
    project_id: rec.project_id ? String(rec.project_id) : null,
    total: Number.isFinite(total) && total > 0 ? total : null,
    notes: Number.isInteger(rec?.stats?.total_notes) ? rec.stats.total_notes : null,
    due_date: rec.due_date || null,
    created_at: rec.created_on || null, // Procore calls it created_on
    status_changed_at: rec.last_status_change || null, // when it entered its current bucket
    // The bid's primary contact on the board: null when none; id "0" or empty when it is just typed in and isn't a
    // person in the Procore directory.
    has_contact_field: "primary_contact" in rec,
    primary_contact: rec.primary_contact && typeof rec.primary_contact === "object"
      ? { id: rec.primary_contact.id != null ? String(rec.primary_contact.id) : null, name: rec.primary_contact.name || null, email: rec.primary_contact.email || null, phone: rec.primary_contact.phone || null }
      : null,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Reads the wanted pages one at a time. `pages` is a list of page numbers; with `tailFrom` it carries on
// from that page until an empty one. Returns the rows by page, calls used, and why it stopped.
export async function readBoardPages(env, { pages = [], tailFrom = null, maxCalls = 90 }) {
  const out = { byPage: new Map(), calls: 0, stopped: null, backoff_until: null, ended: false };
  const queue = [...pages];
  let tail = tailFrom;
  while (out.calls < maxCalls) {
    let page;
    if (queue.length) page = queue.shift();
    else if (tail != null && tail <= MAX_PAGES) page = tail++;
    else { out.ended = tail == null; break; }

    const r = await procoreGet(env, BID_BOARD_PATH(env), { version: "v2.0", query: { per_page: 100, page } });
    out.calls++;
    if (r.status === 429) {
      const reset = Number(r.rate.reset);
      out.stopped = "rate_limited";
      out.backoff_until = reset ? new Date(reset * 1000 + 5000).toISOString() : new Date(Date.now() + 15 * 60000).toISOString();
      break;
    }
    if (!r.ok) { out.stopped = `http_${r.status}`; break; }
    const rows = Array.isArray(r.data?.data) ? r.data.data : Array.isArray(r.data) ? r.data : [];
    if (!rows.length) { out.byPage.set(page, []); if (tail != null && page >= tail - 1) { out.ended = true; break; } continue; }
    out.byPage.set(page, rows);

    // Stay inside the short (25) window: wait for its reset when nearly out, never more than 30 s.
    const remaining = r.rate.remaining == null ? null : Number(r.rate.remaining);
    const reset = Number(r.rate.reset);
    if (remaining != null && remaining <= 1 && reset) {
      const wait = reset * 1000 - Date.now() + 1000;
      if (wait > 30000) { out.stopped = "short_window_far"; out.backoff_until = new Date(reset * 1000 + 1000).toISOString(); break; }
      if (wait > 0) await sleep(wait);
    }
  }
  return out;
}

// One bid by id (opening a bid in CRM): 1 call.
export async function readOneBid(env, id) {
  const r = await procoreGet(env, `${BID_BOARD_PATH(env)}/${encodeURIComponent(id)}`, { version: "v2.0" });
  if (r.status === 429) return { ok: false, stopped: "rate_limited", backoff_until: r.rate.reset ? new Date(Number(r.rate.reset) * 1000 + 5000).toISOString() : null };
  if (!r.ok) return { ok: false, stopped: `http_${r.status}` };
  const rec = r.data?.data || r.data;
  return rec && rec.id ? { ok: true, rec, rate: r.rate } : { ok: false, stopped: "empty" };
}

// The bid's "Date Submitted (Bid Board Only)" custom field: 1 call. Custom fields aren't part of the bid record itself.
// `date` is null when estimating left it blank; `found` says whether the field came back at all.
export async function readDateSubmitted(env, id) {
  const r = await procoreGet(env, `${BID_BOARD_PATH(env)}/${encodeURIComponent(id)}/custom_fields`, { version: "v2.0" });
  if (r.status === 429) return { ok: false, stopped: "rate_limited", backoff_until: r.rate.reset ? new Date(Number(r.rate.reset) * 1000 + 5000).toISOString() : null };
  if (!r.ok) return { ok: false, stopped: `http_${r.status}`, rate: r.rate };
  const body = r.data?.data ?? r.data;
  const list = Array.isArray(body) ? body : Array.isArray(body?.custom_fields) ? body.custom_fields : [];
  const f = list.find((x) => /^date submitted/i.test(String(x?.name ?? x?.label ?? "").trim()));
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(f?.value ?? ""));
  return { ok: true, found: Boolean(f), date: m ? m[1] : null, rate: r.rate, fields: list.length };
}

// Procore's short window allows 25 calls. Waits for its reset when nearly out; false when that is too far off.
export async function paceProcore(rate, keep = 2) {
  const remaining = rate?.remaining == null ? null : Number(rate.remaining);
  const reset = Number(rate?.reset);
  if (remaining == null || remaining > keep || !reset) return true;
  const wait = reset * 1000 - Date.now() + 1000;
  if (wait > 60000) return false;
  if (wait > 0) await sleep(wait);
  return true;
}

export { procoreConfigured };
