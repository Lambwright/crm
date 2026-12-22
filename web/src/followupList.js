// The Follow-ups list: filtering, sorting and the Excel export, kept apart from the screen.
import { STAGE_LABELS } from "./stages.js";
import { flagLabel, flagOf } from "./flags.js";
import { buildXlsx, colName } from "./xlsx.js";

export const BIG_VALUE = 100000; // shown in green, as on the follow-up sheet
export const dayStr = (d) => (d ? String(d).slice(0, 10) : null);
export function localDay(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const DAY = 86400000;
export const daysBetween = (from, to) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY);

export const valueOf = (b) => { const v = Number(b.submitted_value) || Number(b.estimated_value) || 0; return v > 0 ? v : null; };
export const ownerOf = (b) => b.owner_username || (b.stage === "estimating" ? b.estimator_username : null) || null;
// Project names start with the province ("ON - KPS - ..."); the client's own province is the fallback.
export function locationOf(b) { const m = /^\s*([A-Za-z]{2})\s*[–—-]/.exec(b.project_name || ""); return (m ? m[1].toUpperCase() : b.company_province) || null; }
export const contactOf = (b) => ({
  name: [b.contact_first_name, b.contact_last_name].filter(Boolean).join(" ") || b.procore_contact_name || null,
  email: b.contact_email || b.procore_contact_email || null, phone: b.procore_contact_phone || null,
});

export const EMPTY_FILTERS = { q: "", company: "", location: "", min: "", max: "", stage: "", flag: "", owner: "", due: "", contact: "", sort: "due" };

export function applyFilters(bids, f, { me, today }) {
  const q = f.q.trim().toLowerCase();
  const min = f.min === "" ? null : Number(f.min), max = f.max === "" ? null : Number(f.max);
  const out = bids.filter((b) => {
    if (q && !`${b.project_name} ${b.company_name || ""} ${b.latest_note || ""}`.toLowerCase().includes(q)) return false;
    if (f.company && (b.company_name || "") !== f.company) return false;
    if (f.location && locationOf(b) !== f.location) return false;
    if (f.stage && b.stage !== f.stage) return false;
    const v = valueOf(b);
    if (min !== null && !(v !== null && v >= min)) return false;
    if (max !== null && !(v !== null && v <= max)) return false;
    if (f.flag === "none" ? flagOf(b) : f.flag && flagOf(b)?.key !== f.flag) return false;
    const owner = ownerOf(b);
    if (f.owner === "none" ? owner : f.owner && owner !== (f.owner === "me" ? me : f.owner)) return false;
    const due = dayStr(b.next_action_date);
    if (f.due === "none" && due) return false;
    if (f.due === "overdue" && !(due && due < today)) return false;
    if (f.due === "now" && due && due > today) return false;
    if (f.due === "week" && !(due && daysBetween(today, due) <= 7)) return false;
    const last = localDay(b.last_contact_at);
    if (f.contact === "never" && last) return false;
    if (["14", "30", "60"].includes(f.contact) && last && daysBetween(last, today) < Number(f.contact)) return false;
    return true;
  });
  const by = {
    due: (a, b) => (dayStr(a.next_action_date) || "0").localeCompare(dayStr(b.next_action_date) || "0"),
    value: (a, b) => (valueOf(b) || 0) - (valueOf(a) || 0),
    client: (a, b) => (a.company_name || "~").localeCompare(b.company_name || "~"),
    contact: (a, b) => (a.last_contact_at || "0").localeCompare(b.last_contact_at || "0"),
  }[f.sort] || (() => 0);
  return out.sort((a, b) => by(a, b) || a.project_name.localeCompare(b.project_name));
}

export function exportFollowups(bids, { nameOf }) {
  const cols = [["#", 5], ["STATUS", 22], ["PROJECT NAME", 62], ["VALUE", 15], ["EMAIL FOLLOW-UP", 17], ["PHONE FOLLOW-UP", 17], ["DIRECT CONTACT", 34], ["NOTES", 60], ["FLAG", 28], ["NEXT FOLLOW-UP", 17], ["OWNER", 20], ["CLIENT", 30], ["LOCATION", 11]];
  const head = { bold: true, fill: "D9D9D9", wrap: true };
  const last = bids.length + 2, V = colName(3);
  const total = bids.reduce((a, b) => a + (valueOf(b) || 0), 0);
  // SUBTOTAL so the total follows Excel's own filter.
  const top = [null, null, { v: `${bids.length} bids`, bold: true }, { t: "formula", v: `SUBTOTAL(109,${V}3:${V}${Math.max(last, 3)})`, cached: Math.round(total * 100) / 100, bold: true }];
  const rows = bids.map((b, i) => {
    const f = flagOf(b), c = contactOf(b), v = valueOf(b), fill = f?.xl;
    const x = (val, t, extra) => ({ v: val, t, fill, ...extra });
    return [x(i + 1, "int"), x(STAGE_LABELS[b.stage] || b.stage), x(b.project_name, "text", { wrap: true }), x(v, "money", v >= BIG_VALUE ? { color: "006100", bold: true } : {}),
      x(localDay(b.last_email_at), "date"), x(localDay(b.last_call_at), "date"), x(c.email || c.name || ""), x(b.latest_note || "", "text", { wrap: true }),
      x(flagLabel(b)), x(dayStr(b.next_action_date), "date"), x(ownerOf(b) ? nameOf(ownerOf(b)) : ""), x(b.company_name || ""), x(locationOf(b) || "")];
  });
  return buildXlsx({ sheet: "Bid Follow-up", columns: cols.map(([, width]) => ({ width })), rows: [top, cols.map(([v]) => ({ v, ...head })), ...rows], headerRow: 2, filterRows: last });
}
