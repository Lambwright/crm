// Notes on a bid, kept in step with the notes on its Procore Bid Board record (Ben, 2026-12-22).
//   - A note written in CRM is saved here first, then added to the Procore bid. If Procore can't take it, the hourly scan
//     tries again.
//   - Notes written in Procore are copied here. Procore gives { id, updated_at, value } and no author.
//   - A note edited or removed in Procore is edited or removed here. CRM never edits or deletes a Procore note.
import { BID_BOARD_PATH, procoreGet, procoreSend } from "./procore.js";

const NOTES_PATH = (env, boardId) => `${BID_BOARD_PATH(env)}/${encodeURIComponent(boardId)}/notes`;
export const NOTES_PAGE = 100;
export const NOTE_MAX = 2000;

// Procore shows every note CRM adds as the integration's, so the text itself says who wrote it.
export const procoreText = (body, who, day) => `${body}\n(${who}, from CRM, ${day})`;

// Procore notes can carry rich text; CRM shows plain text.
export function plainText(value) {
  return String(value ?? "")
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
const same = (a, b) => plainText(a).replace(/\s+/g, " ") === plainText(b).replace(/\s+/g, " ");

// What to change here so CRM matches Procore. `local` = this bid's notes that aren't deleted; `remote` = Procore's.
// `complete` says the whole list was read: only then can a missing note be taken as removed.
export function planNotes(local, remote, { complete = true } = {}) {
  const plan = { link: [], update: [], insert: [], remove: [] };
  const byId = new Map(local.filter((n) => n.procore_note_id).map((n) => [String(n.procore_note_id), n]));
  // Sent, but the answer never came back with an id: matched by its exact text so it is never added twice.
  const waiting = local.filter((n) => !n.procore_note_id && n.source === "crm" && n.procore_text);
  const seen = new Set();
  for (const r of remote) {
    const id = String(r.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const mine = byId.get(id);
    if (mine) {
      if (!same(mine.procore_text, r.value)) plan.update.push({ id: mine.id, body: plainText(r.value), value: String(r.value ?? "") });
      continue;
    }
    const i = waiting.findIndex((n) => same(n.procore_text, r.value));
    if (i !== -1) { plan.link.push({ id: waiting[i].id, procore_note_id: id }); waiting.splice(i, 1); continue; }
    if (plainText(r.value)) plan.insert.push({ procore_note_id: id, body: plainText(r.value), value: String(r.value), at: r.updated_at || r.created_at || null });
  }
  if (complete) for (const [id, n] of byId) if (!seen.has(id)) plan.remove.push(n.id);
  return plan;
}

const backoffAt = (rate) => new Date(Number(rate?.reset) ? Number(rate.reset) * 1000 + 5000 : Date.now() + 15 * 60000).toISOString();

// 1 Procore call.
async function readNotes(env, boardId) {
  const r = await procoreGet(env, NOTES_PATH(env, boardId), { version: "v2.0", query: { per_page: NOTES_PAGE, page: 1 } });
  if (r.status === 429) return { ok: false, stopped: "rate_limited", backoff_until: backoffAt(r.rate), rate: r.rate };
  // Anything that isn't a list is a failure, never "this bid has no notes".
  const list = Array.isArray(r.data?.data) ? r.data.data : Array.isArray(r.data) ? r.data : null;
  if (!r.ok || !list) return { ok: false, stopped: r.ok ? "unexpected_answer" : `http_${r.status}`, rate: r.rate };
  return { ok: true, notes: list.filter((n) => n && n.id != null), complete: list.length < NOTES_PAGE, rate: r.rate };
}

// Copies Procore's notes for one bid into CRM: 1 Procore call.
export async function pullNotes(env, sql, bid) {
  const r = await readNotes(env, bid.procore_bid_board_id);
  if (!r.ok) return { ...r, calls: 1, changed: 0 };
  const local = await sql`select id, source, procore_note_id, procore_text from bid_notes where bid_id = ${bid.id} and deleted_at is null`;
  const plan = planNotes(local, r.notes, { complete: r.complete });
  for (const l of plan.link) await sql`update bid_notes set procore_note_id = ${l.procore_note_id}, procore_state = 'sent', procore_error = null where id = ${l.id}`;
  for (const u of plan.update) await sql`update bid_notes set body = ${u.body}, procore_text = ${u.value}, updated_at = now() where id = ${u.id}`;
  for (const n of plan.insert) {
    await sql`insert into bid_notes (bid_id, body, source, procore_note_id, procore_text, procore_state, created_at)
      values (${bid.id}, ${n.body}, 'procore', ${n.procore_note_id}, ${n.value}, 'sent', coalesce(${n.at}::timestamptz, now()))
      on conflict (bid_id, procore_note_id) where procore_note_id is not null do nothing`;
  }
  for (const id of plan.remove) await sql`update bid_notes set deleted_at = now() where id = ${id}`;
  await sql`update bids set procore_notes_read = procore_notes_total, procore_notes_checked_at = now() where id = ${bid.id}`;
  return { ok: true, calls: 1, changed: plan.link.length + plan.update.length + plan.insert.length + plan.remove.length, rate: r.rate };
}

// Adds one CRM note to the Procore bid: 1 call. The caller has made sure it isn't there already.
export async function sendNote(env, sql, note, boardId) {
  let r;
  try { r = await procoreSend(env, "POST", NOTES_PATH(env, boardId), { value: note.procore_text }, { contentType: "application/json" }); }
  catch (e) { r = { ok: false, status: 0, data: null, rate: {} }; }
  if (r.ok) {
    const id = (r.data?.data ?? r.data)?.id;
    await sql`update bid_notes set procore_state = 'sent', procore_note_id = ${id != null ? String(id) : null}, procore_error = null, updated_at = now() where id = ${note.id}`;
    return { ok: true, calls: 1, rate: r.rate };
  }
  const why = r.status === 429 ? "Procore asked CRM to slow down" : r.status ? `Procore answered HTTP ${r.status}` : "Couldn't reach Procore";
  await sql`update bid_notes set procore_state = 'pending', procore_tries = procore_tries + 1, procore_error = ${why}, updated_at = now() where id = ${note.id}`;
  return { ok: false, calls: 1, rate: r.rate, stopped: r.status === 429 ? "rate_limited" : `http_${r.status}`, backoff_until: r.status === 429 ? backoffAt(r.rate) : null, why };
}
