import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { STAGE_LABELS, STAGE_ORDER } from "../stages.js";
import CardBoard, { cleanLayout, defaultLayout } from "./CardBoard.jsx";
import DataTable from "./DataTable.jsx";
import { fmtMoney, fmtNum } from "./dashboardCards.jsx";
import CustomerTable from "./CustomerTable.jsx";
import Loading from "./Loading.jsx";

// Einbau's fiscal year runs Oct 1 - Sep 30 and is named for the year it ends
// in, so from 2026-10-01 we're in FY2027 (Ben, 2026-10-06). Calendar quarters
// already line up with fiscal quarters (Q1 = Oct-Dec), so only the year needs
// its own tabs.
const FY_NOW = (() => {
  const n = new Date();
  return n.getMonth() >= 9 ? n.getFullYear() + 1 : n.getFullYear();
})();

const RANGES = [
  { key: "all", label: "All Time", phrase: "at any time" },
  { key: "fy", label: `This Fiscal Year (FY${FY_NOW})`, phrase: `this fiscal year (FY${FY_NOW})` },
  { key: "last_fy", label: `Last Fiscal Year (FY${FY_NOW - 1})`, phrase: `last fiscal year (FY${FY_NOW - 1})` },
  { key: "year", label: "This Calendar Year", phrase: "this calendar year" },
  { key: "quarter", label: "This Quarter", phrase: "this quarter" },
  { key: "month", label: "This Month", phrase: "this month" },
  { key: "week", label: "This Week", phrase: "this week" },
  { key: "last_week", label: "Last Week", phrase: "last week" },
  { key: "custom", label: "Custom range…", phrase: "in the chosen dates" },
];

// Count vs dollar-value view for every tile that has both (Ben, 2026-10-05).
const BASES = [
  { key: "count", label: "# Bids" },
  { key: "value", label: "$ Value" },
];

// Monday-to-Sunday dates for the week-based ranges, computed the same way the
// worker does, so the caption under the tabs says exactly what's included.
function weekCaption(rangeKey) {
  const now = new Date();
  const diffToMonday = now.getDay() === 0 ? 6 : now.getDay() - 1;
  const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
  const start = rangeKey === "last_week" ? new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - 7) : thisMonday;
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const f = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return rangeKey === "last_week" ? `${f(start)} – ${f(end)}` : `${f(start)} – today`;
}

// Exact dates for the periods that aren't obvious from their name. `period`
// comes from the worker so the dates here can never disagree with what it ran.
function periodCaption(range, period, rangeInfo) {
  if (range === "custom") return `Custom range, ${rangeInfo.phrase} (both dates included). Win rates count bids decided in it; other figures count bids created in it.`;
  if (range === "week" || range === "last_week") return `${rangeInfo.label}: ${weekCaption(range)} (Monday to Sunday). Win rates count bids decided in it; other figures count bids created in it.`;
  if (range === "all") return "Showing every bid on record.";
  const f = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  if ((range === "fy" || range === "last_fy") && period) {
    const start = new Date(period.start);
    const end = period.end ? new Date(new Date(period.end).getTime() - 86400000) : null; // end is exclusive
    return `${rangeInfo.label}: ${f(start)} – ${end ? f(end) : "today"}. Win rates count bids decided in that period; other figures count bids created in it.`;
  }
  return `Win rates count bids decided ${rangeInfo.phrase}; other figures count bids created ${rangeInfo.phrase}.`;
}

export default function Dashboard() {
  const [range, setRange] = useState("all");
  const [basis, setBasis] = useState("count");
  // Win rate card toggle (Ben, 2026-10-06): pipeline by default. The customer
  // table rates each customer on the same basis, against the same overall rate.
  const [rateMode, setRateMode] = useState("pipeline");
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  // The cards, as this person arranged them. Saved a moment after the last change.
  const [layout, setLayout] = useState(null);
  const cardSave = useRef(null);
  useEffect(() => { api.getDashboardCards().then((r) => setLayout(cleanLayout(r.layout))).catch(() => setLayout(defaultLayout())); }, []);
  function changeLayout(next) {
    setLayout(next);
    clearTimeout(cardSave.current);
    cardSave.current = setTimeout(() => api.saveDashboardCards(next).catch(() => {}), 600);
  }
  // Custom range: inclusive dates from the pickers (YYYY-MM-DD). Defaults to
  // the current fiscal year so switching to Custom starts from something sensible.
  const [from, setFrom] = useState(`${FY_NOW - 1}-10-01`);
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    // Editing the dates keeps the current figures on screen until the new ones
    // arrive, so the pickers don't vanish mid-edit.
    setSummary((s) => (range === "custom" && s && s.period && s.period.key === "custom" ? s : null));
    let live = true;
    api.getDashboardSummary(range, from, to).then((d) => live && setSummary(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [range, from, to]);

  if (error) return <div className="card" style={{ color: "var(--red)" }}>{error}</div>;
  if (!layout || !summary || (summary.period && summary.period.key !== range)) return <Loading />;

  const rangeInfo = range === "custom"
    ? { key: "custom", label: "Custom range", phrase: `from ${from || "the beginning"} to ${to || "today"}` }
    : RANGES.find((r) => r.key === range);
  const openRows = (summary.by_stage || []).filter((r) => !["complete", "lost", "no_bid"].includes(r.stage));
  const openValue = openRows.reduce((sum, r) => sum + Number(r.pipeline_value || 0), 0);
  const openCount = openRows.reduce((sum, r) => sum + Number(r.count || 0), 0);

  const isValue = basis === "value";
  const isPipeline = rateMode === "pipeline";
  const show = (n) => (isValue ? fmtMoney(n) : fmtNum(n));

  const decided = isValue ? summary.decided_win_rate_value_components : summary.decided_win_rate_components;
  const pipeline = isValue ? summary.pipeline_win_rate_value_components : summary.pipeline_win_rate_components;
  const decidedRate = isValue ? summary.decided_win_rate_value : summary.decided_win_rate;
  const pipelineRate = isValue ? summary.pipeline_win_rate_value : summary.pipeline_win_rate;
  const wonLost = decided || { complete: 0, lost: 0 };
  const overallRate = isPipeline ? pipelineRate : decidedRate;

  const archivedNote = summary.include_archived ? "archived bids included" : "archived bids excluded";
  const cardData = {
    summary, rangeInfo, isValue, isPipeline, show, archivedNote, openCount, openValue, rateMode, setRateMode,
    pipeline, decided, pipelineRate, decidedRate, overallRate, won: wonLost.complete, lost: wonLost.lost,
  };
  const stageRows = STAGE_ORDER.map((s, i) => ({ order: i, ...(summary.by_stage || []).find((r) => r.stage === s) })).filter((r) => r.stage);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 8 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-secondary)" }}>
          Period
          <select value={range} onChange={(e) => setRange(e.target.value)} style={{ minWidth: 220 }}>
            {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>
        {range === "custom" && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-secondary)" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>From
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>To
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        )}
        <div className="tabs" style={{ marginBottom: 0 }} title="Switch the tiles that have both between a count of bids and their dollar value">
          {BASES.map((b) => (
            <button key={b.key} className={`tab ${basis === b.key ? "active" : ""}`} onClick={() => setBasis(b.key)}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
      <p className="field-help" style={{ marginBottom: 14 }}>{periodCaption(range, summary.period, rangeInfo)}</p>

      <CardBoard layout={layout} onChange={changeLayout} data={cardData} />

      <div className="card-title">Pipeline by stage</div>
      <DataTable
        rows={stageRows} rowKey={(r) => r.stage} start={{ key: "order", dir: "asc" }} empty="No bids in this period."
        cols={[
          { key: "order", label: "Stage", render: (r) => STAGE_LABELS[r.stage] },
          { key: "count", label: "Bids", num: true, render: (r) => fmtNum(r.count) },
          { key: "pipeline_value", label: "Value", num: true, render: (r) => fmtMoney(r.pipeline_value) },
        ]}
      />

      <div>
        <CustomerTable
          key={range}
          rows={summary.by_company || []}
          basis={basis}
          mode={rateMode}
          overallRate={overallRate}
          periodPhrase={rangeInfo.phrase}
          shortPeriod={["week", "last_week", "month"].includes(range)}
        />
      </div>

      <div>
        <div className="card-title">Why we lose when the client awards elsewhere (ENA)</div>
        <DataTable
          rows={summary.ena_reasons || []} rowKey={(r) => r.label} start={{ key: "count", dir: "desc" }}
          empty={'No Lost (ENA) bids with a reason in this period yet. The reason is picked when someone marks a bid "Einbau not awarded".'}
          cols={[
            { key: "label", label: "Reason" },
            { key: "count", label: "Bids", num: true, render: (r) => fmtNum(r.count) },
            { key: "value", label: "Quoted value", num: true, render: (r) => fmtMoney(r.value) },
          ]}
        />
        <div className="field-help" style={{ margin: "-18px 0 24px" }}>Counted by the date the bid was closed. Quoted value is the submitted value, or the estimate when none was entered.</div>
      </div>

      <div>
        <div className="card-title">By region</div>
        <DataTable
          rows={summary.by_region || []} rowKey={(r) => r.region} start={{ key: "total_value", dir: "desc" }}
          empty="No region data yet. Set a company's region under Companies."
          cols={[
            { key: "region", label: "Region" },
            { key: "bid_count", label: "Bids", num: true, render: (r) => fmtNum(r.bid_count) },
            { key: "won_count", label: "Won", num: true, render: (r) => fmtNum(r.won_count) },
            { key: "lost_count", label: "Lost", num: true, render: (r) => fmtNum(r.lost_count) },
            { key: "total_value", label: "Total value", num: true, render: (r) => fmtMoney(r.total_value) },
          ]}
        />
      </div>
    </>
  );
}
