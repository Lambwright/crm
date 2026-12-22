// CRM's own Procore app (client_credentials), created 2026-12-15 so the pipeline gets its own
// 600-calls-an-hour allowance instead of sharing HANDOFF's. Same token flow as HANDOFF/PUNCH/TALLY.
//
// Secrets: PROCORE_CLIENT_ID, PROCORE_CLIENT_SECRET (the app's PRODUCTION credentials)
// Vars:    PROCORE_COMPANY_ID, PROCORE_API_BASE (see wrangler.jsonc)
//
// Reads only for now. There is deliberately no write helper yet: writing a status to a real Bid Board
// record waits for Ben's OK and a test on a bid he picks. Never save a 429 as data: callers treat any
// !ok as "write nothing and try later".

let cachedToken = null;
let tokenExpiresAt = 0;

export function procoreConfigured(env) {
  const missing = ["PROCORE_CLIENT_ID", "PROCORE_CLIENT_SECRET", "PROCORE_COMPANY_ID", "PROCORE_API_BASE"].filter((k) => !env[k]);
  return { ok: missing.length === 0, missing };
}

async function getToken(env, force = false) {
  const now = Date.now();
  if (!force && cachedToken && now < tokenExpiresAt - 60000) return cachedToken;
  const res = await fetch("https://login.procore.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=client_credentials&client_id=${encodeURIComponent(env.PROCORE_CLIENT_ID)}&client_secret=${encodeURIComponent(env.PROCORE_CLIENT_SECRET)}`,
  });
  if (!res.ok) throw new Error(`Procore token exchange failed (HTTP ${res.status})`);
  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + (Number(data.expires_in) || 3600) * 1000;
  return cachedToken;
}

// One GET. Returns { ok, status, data, rate } and never throws on a non-2xx. `rate` carries Procore's
// rate-limit headers so callers can see how much allowance is left.
export async function procoreGet(env, path, { version = "v1.0", query } = {}) {
  let url = `${env.PROCORE_API_BASE}/rest/${version}${path}`;
  if (query) {
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) usp.append(k, String(v));
    url += (url.includes("?") ? "&" : "?") + usp.toString();
  }
  const send = async (token) => fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Procore-Company-Id": env.PROCORE_COMPANY_ID } });
  let res = await send(await getToken(env));
  if (res.status === 401) res = await send(await getToken(env, true));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  const rate = {
    limit: res.headers.get("x-rate-limit-limit"),
    remaining: res.headers.get("x-rate-limit-remaining"),
    reset: res.headers.get("x-rate-limit-reset"),
  };
  return { ok: res.ok, status: res.status, data, rate };
}

export const BID_BOARD_PATH = (env) => `/companies/${env.PROCORE_COMPANY_ID}/estimating/bid_board_projects`;

// Admin check: can CRM's app get a token and read one page of the Bid Board? One Procore call (plus the
// token request, which isn't counted against the API allowance). Returns counts only, no bid details.
export async function procoreCheck(env) {
  const cfg = procoreConfigured(env);
  if (!cfg.ok) return { ok: false, stage: "config", detail: `Not set yet: ${cfg.missing.join(", ")}` };
  let r;
  try {
    r = await procoreGet(env, BID_BOARD_PATH(env), { version: "v2.0", query: { per_page: 100, page: 1 } });
  } catch (e) {
    return { ok: false, stage: "token", detail: e.message };
  }
  if (!r.ok) return { ok: false, stage: "bid_board", http_status: r.status, detail: typeof r.data === "string" ? r.data.slice(0, 200) : JSON.stringify(r.data).slice(0, 200), rate: r.rate };
  const rows = Array.isArray(r.data?.data) ? r.data.data : Array.isArray(r.data) ? r.data : [];
  const statuses = {};
  let archived = 0;
  for (const b of rows) {
    statuses[b.status || "(none)"] = (statuses[b.status || "(none)"] || 0) + 1;
    if (b.archived) archived++;
  }
  // One more call: can a single bid be read by its id (so opening a bid can check just that one)?
  let single = null;
  const open = rows.find((b) => !b.archived) || rows[0];
  if (open) {
    const one = await procoreGet(env, `${BID_BOARD_PATH(env)}/${open.id}`, { version: "v2.0" });
    const rec = one.data?.data || one.data;
    single = { ok: one.ok, http_status: one.status, status_matches_list: one.ok ? (rec?.status === open.status) : null, has_updated_at: one.ok ? Boolean(rec && (rec.updated_at || rec.updatedAt)) : null };
  }
  const withPrimaryField = rows.filter((x) => x && typeof x === 'object' && 'primary_contact' in x).length;
  const withPrimaryValue = rows.filter((x) => x && x.primary_contact).length;
  return { ok: true, records_on_page: rows.length, asked_for: 100, archived_on_page: archived, statuses_on_page: statuses, list_has_primary_contact_field: withPrimaryField, list_primary_contact_filled: withPrimaryValue, single_read: single, rate: r.rate };
}

// ---------------------------------------------------------------------------
// Webhook test (Ben, 2026-12-15: "Test the webhook please"). One hook under CRM's own namespace,
// subscribed to Procore's company-level "Bids" resource (UPDATE events only: Procore offers no
// create/delete for it). The question being tested is whether it fires when a Bid Board bid changes
// status, or only for the Bidding tool's subcontractor bids.
//
// Safety, from LEDGER's api-directory notes: POST /webhooks/hooks is an UPSERT keyed on
// namespace + api_version, and once overwritten a hook's header can't be recovered. So this uses a
// namespace nobody else uses (einbau-crm), refuses if it already exists, and checks the returned id
// against every hook it could see before adding the trigger. Existing hooks are only read.
// The Authorization header Procore will send comes from the PROCORE_WEBHOOK_SECRET Worker secret and
// never passes through any chat or log.
// ---------------------------------------------------------------------------
const HOOK_NAMESPACE = "einbau-crm";
const HOOK_VERSION = "v2";
const LEDGER_HOOK_ID = 19725765; // einbau-ledger/v2, never to be touched

async function hookCall(env, method, path, { query, body } = {}) {
  const usp = new URLSearchParams({ company_id: env.PROCORE_COMPANY_ID, ...(query || {}) });
  const url = `${env.PROCORE_API_BASE}/rest/v1.0${path}?${usp.toString()}`;
  const send = async (token) => fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json", "Procore-Company-Id": env.PROCORE_COMPANY_ID },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let res = await send(await getToken(env));
  if (res.status === 401) res = await send(await getToken(env, true));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

const asList = (d) => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : []);

export async function procoreWebhookStatus(env) {
  const cfg = procoreConfigured(env);
  if (!cfg.ok) return { ok: false, detail: `Not set yet: ${cfg.missing.join(", ")}` };
  const hooks = await hookCall(env, "GET", "/webhooks/hooks", { query: { namespace: HOOK_NAMESPACE } });
  if (!hooks.ok) return { ok: false, http_status: hooks.status, detail: JSON.stringify(hooks.data).slice(0, 300) };
  const out = [];
  for (const h of asList(hooks.data)) {
    const trig = await hookCall(env, "GET", `/webhooks/hooks/${h.id}/triggers`);
    // What Procore says it tried to deliver and how our endpoint answered (tells "never fired" from "fired but refused").
    const del = await hookCall(env, "GET", `/webhooks/hooks/${h.id}/deliveries`, { query: { per_page: 20 } });
    const deliveries = asList(del.data).map((d) => ({ at: d.started_at, status: d.response_status, outcome: d.outcome, error: d.response_error || null, resource: d.event?.resource_name, event_type: d.event?.event_type }));
    out.push({ id: h.id, namespace: h.namespace, destination_url: h.destination_url, triggers: asList(trig.data).map((t) => `${t.resource_name} ${t.event_type}`), deliveries_http: del.status, deliveries });
  }
  return { ok: true, hooks: out };
}

export async function procoreWebhookSetup(env) {
  const cfg = procoreConfigured(env);
  if (!cfg.ok) return { ok: false, stage: "config", detail: `Not set yet: ${cfg.missing.join(", ")}` };
  if (!env.PROCORE_WEBHOOK_SECRET) return { ok: false, stage: "config", detail: "Not set yet: PROCORE_WEBHOOK_SECRET" };

  const mine = await hookCall(env, "GET", "/webhooks/hooks", { query: { namespace: HOOK_NAMESPACE } });
  if (!mine.ok) return { ok: false, stage: "list_mine", http_status: mine.status, detail: JSON.stringify(mine.data).slice(0, 300) };
  if (asList(mine.data).length) return { ok: false, stage: "exists", detail: `A hook already exists under ${HOOK_NAMESPACE}; nothing was created.`, hooks: asList(mine.data).map((h) => h.id) };

  const others = await hookCall(env, "GET", "/webhooks/hooks");
  const seen = new Set(asList(others.data).map((h) => Number(h.id)));
  seen.add(LEDGER_HOOK_ID);

  const created = await hookCall(env, "POST", "/webhooks/hooks", {
    body: { hook: { api_version: HOOK_VERSION, namespace: HOOK_NAMESPACE, destination_url: "https://crm-worker.ben-a90.workers.dev/procore-webhook", destination_headers: { Authorization: `Bearer ${env.PROCORE_WEBHOOK_SECRET}` } } },
  });
  if (!created.ok) return { ok: false, stage: "create_hook", http_status: created.status, detail: JSON.stringify(created.data).slice(0, 300) };
  const id = Number(created.data?.id ?? created.data?.data?.id);
  if (!id) return { ok: false, stage: "create_hook", detail: "Procore answered without a hook id: " + JSON.stringify(created.data).slice(0, 200) };
  if (seen.has(id)) return { ok: false, stage: "id_collision", detail: `Procore returned hook ${id}, which is an existing hook. Stopped before adding any trigger; check that hook's destination in Procore.` };

  const trig = await hookCall(env, "POST", `/webhooks/hooks/${id}/triggers`, {
    body: { api_version: HOOK_VERSION, trigger: { api_version: HOOK_VERSION, resource_name: "Bids", event_type: "UPDATE" } },
  });
  if (!trig.ok) return { ok: false, stage: "create_trigger", hook_id: id, http_status: trig.status, detail: JSON.stringify(trig.data).slice(0, 300) };
  return { ok: true, hook_id: id, trigger: "Bids UPDATE" };
}

// Removes the test hook (Ben, 2026-12-15: the "Bids" webhook never fired for a Bid Board status change).
// Only ever touches a hook found under CRM's own namespace; anything else is left alone.
export async function procoreWebhookRemove(env) {
  const cfg = procoreConfigured(env);
  if (!cfg.ok) return { ok: false, detail: `Not set yet: ${cfg.missing.join(", ")}` };
  const mine = await hookCall(env, "GET", "/webhooks/hooks", { query: { namespace: HOOK_NAMESPACE } });
  if (!mine.ok) return { ok: false, stage: "list", http_status: mine.status };
  const removed = [];
  for (const h of asList(mine.data)) {
    if (h.namespace !== HOOK_NAMESPACE || Number(h.id) === LEDGER_HOOK_ID) continue;
    const del = await hookCall(env, "DELETE", `/webhooks/hooks/${h.id}`);
    removed.push({ id: h.id, ok: del.ok, http_status: del.status });
  }
  return { ok: removed.every((r) => r.ok), removed };
}

// Admin look at one Bid Board record's SHAPE (Ben, 2026-12-15): which fields carry the customer company and
// the invitation details. Read-only, one call. Contact details are left out; only key names, the company
// block and short scalar values are returned.
export async function procoreBidShape(env, id) {
  const r = await procoreGet(env, `${BID_BOARD_PATH(env)}/${encodeURIComponent(id)}`, { version: "v2.0" });
  if (!r.ok) return { ok: false, http_status: r.status };
  const rec = r.data?.data || r.data || {};
  const scalars = {};
  for (const [k, v] of Object.entries(rec)) if (v == null || ["string", "number", "boolean"].includes(typeof v)) scalars[k] = typeof v === "string" ? v.slice(0, 80) : v;
  // The primary contact: what shape it comes in (key names, and whether it has an id), never the person's details.
  const pc = rec.primary_contact;
  const primary_contact_shape = pc && typeof pc === "object" ? { keys: Object.keys(pc), id: pc.id ?? null, id_type: typeof pc.id } : pc === null || pc === undefined ? null : { scalar_type: typeof pc, value: typeof pc === "string" ? pc.slice(0, 6) + "…" : pc };
  const objects = {};
  for (const [k, v] of Object.entries(rec)) if (v && typeof v === "object" && !/contact|email|phone|user/i.test(k)) objects[k] = Array.isArray(v) ? `[array of ${v.length}]` : Object.fromEntries(Object.entries(v).filter(([, x]) => x == null || ["string", "number", "boolean"].includes(typeof x)).map(([a, x]) => [a, typeof x === "string" ? x.slice(0, 80) : x]));
  // Custom fields such as "Date Submitted (Bid Board Only)": how they come back. Only dates and field names are shown.
  const custom = [];
  const walk = (v, path, depth) => {
    if (custom.length >= 80 || depth > 5 || v == null) return;
    if (typeof v === "object") { for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, depth + 1); return; }
    const leaf = path.split(".").pop();
    const isDate = typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
    custom.push({ path, value: isDate || /^(label|name|id|data_type|type)$/i.test(leaf) ? String(v).slice(0, 60) : typeof v });
  };
  for (const [k, v] of Object.entries(rec)) if (/custom|field|submitted|follow/i.test(k)) walk(v, k, 0);
  return { ok: true, keys: Object.keys(rec), custom, scalars, objects, primary_contact_shape, rate: r.rate };
}

// ---------------------------------------------------------------------------
// Writing a bid's status to the Procore Bid Board (tested 2026-12-15 on a copy bid, every bucket).
// One PATCH of {status} sent as application/merge-patch+json. Every bucket works except INVITATION, which
// Procore refuses through the API ("Unable to set Status ... to Invitation with API call"). Never retried:
// a refused or failed call changes nothing, so the caller must leave CRM as it was.
// ---------------------------------------------------------------------------
export async function procoreSend(env, method, path, body, { version = "v2.0", contentType = "application/merge-patch+json" } = {}) {
  const url = `${env.PROCORE_API_BASE}/rest/${version}${path}`;
  const send = async (token) => fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": contentType, "Procore-Company-Id": env.PROCORE_COMPANY_ID },
    body: JSON.stringify(body),
  });
  let res = await send(await getToken(env));
  if (res.status === 401) res = await send(await getToken(env, true));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data, rate: { limit: res.headers.get("x-rate-limit-limit"), remaining: res.headers.get("x-rate-limit-remaining"), reset: res.headers.get("x-rate-limit-reset") } };
}

export const procoreWriteStatus = (env, boardId, statusCode) => procoreSend(env, "PATCH", `${BID_BOARD_PATH(env)}/${encodeURIComponent(boardId)}`, { status: statusCode });
