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

// owner null = the default: your own bids if you have any, otherwise everyone's. "" = everyone, "none" = unassigned.
export const DEFAULT_FILTERS = { q: "", company: [], location: [], stage: [], flag: [], min: "", max: "", owner: null, due: "", contact: "" };
export const DEFAULT_SORT = { key: "due", dir: "asc" };
export const DUE_OPTIONS = [["now", "Due or overdue"], ["overdue", "Overdue"], ["week", "Due within 7 days"], ["none", "No date set"]];
export const CONTACT_OPTIONS = [["never", "Never contacted"], ["14", "Not in 14 days"], ["30", "Not in 30 days"], ["60", "Not in 60 days"]];

export function applyFilters(bids, f, { me, today }) {
  const q = f.q.trim().toLowerCase();
  const min = f.min === "" ? null : Number(f.min), max = f.max === "" ? null : Number(f.max);
  return bids.filter((b) => {
    if (q && !`${b.project_name} ${b.company_name || ""} ${b.latest_note || ""}`.toLowerCase().includes(q)) return false;
    if (f.company.length && !f.company.includes(b.company_name || "")) return false;
    if (f.location.length && !f.location.includes(locationOf(b))) return false;
    if (f.stage.length && !f.stage.includes(b.stage)) return false;
    if (f.flag.length && !f.flag.includes(flagOf(b)?.key || "none")) return false;
    const v = valueOf(b);
    if (min !== null && !(v !== null && v >= min)) return false;
    if (max !== null && !(v !== null && v <= max)) return false;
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
}

// Blank dates count as the oldest and blank values as the lowest. `first` is the direction a first click on the heading gives.
export const SORTS = {
  name: { label: "Project", first: "asc", of: (b) => (b.project_name || "").toLowerCase() },
  client: { label: "Customer", first: "asc", of: (b) => (b.company_name || "\uffff").toLowerCase() },
  value: { label: "Value", first: "desc", of: (b) => valueOf(b) || 0 },
  email: { label: "Last email", first: "asc", of: (b) => localDay(b.last_email_at) || "" },
  call: { label: "Last call", first: "asc", of: (b) => localDay(b.last_call_at) || "" },
  due: { label: "Next follow-up", first: "asc", of: (b) => dayStr(b.next_action_date) || "" },
  owner: { label: "Owner", first: "asc", of: (b, nameOf) => (ownerOf(b) ? nameOf(ownerOf(b)) : "").toLowerCase() },
};
export function sortBids(bids, sort, nameOf) {
  const of = (SORTS[sort.key] || SORTS.due).of, sign = sort.dir === "desc" ? -1 : 1;
  const cmp = (x, y) => (typeof x === "number" ? x - y : x.localeCompare(y));
  return [...bids].sort((a, b) => sign * cmp(of(a, nameOf), of(b, nameOf)) || a.project_name.localeCompare(b.project_name));
}

// The filters in force, in words: the chips, the PDF and the Excel file's About sheet.
export function describeFilters(f, { nameOf, flagName, money }) {
  const words = (list, name = (x) => x) => list.map(name).join(", ");
  const pick = (options, v) => options.find(([k]) => k === v)?.[1] || v;
  return [
    f.q.trim() && ["Search", `“${f.q.trim()}”`],
    f.owner && ["Owner", f.owner === "me" ? "My bids" : f.owner === "none" ? "Unassigned" : nameOf(f.owner)],
    f.company.length && ["Customer", words(f.company)],
    f.location.length && ["Location", words(f.location)],
    f.stage.length && ["Status", words(f.stage, (s) => STAGE_LABELS[s] || s)],
    f.flag.length && ["Flag", words(f.flag, flagName)],
    (f.min !== "" || f.max !== "") && ["Value", f.max === "" ? `${money(Number(f.min))} or more` : f.min === "" ? `up to ${money(Number(f.max))}` : `${money(Number(f.min))} to ${money(Number(f.max))}`],
    f.due && ["Next follow-up", pick(DUE_OPTIONS, f.due)],
    f.contact && ["Last contact", pick(CONTACT_OPTIONS, f.contact)],
  ].filter(Boolean);
}

export function exportFollowups(bids, { nameOf, about }) {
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
  const info = [["Setting", "Value"].map((v) => ({ v, ...head })), ...about.map(([k, v]) => [{ v: k, bold: true }, { v, wrap: true }])];
  return buildXlsx([
    { name: "Bid Follow-up", columns: cols.map(([, width]) => ({ width })), rows: [top, cols.map(([v]) => ({ v, ...head })), ...rows], headerRow: 2, filterRows: last },
    { name: "About", columns: [{ width: 18 }, { width: 100 }], rows: info },
  ]);
}
