import { STAGE_LABELS, STAGE_ORDER } from "../stages.js";
import { Legend, MiniColumns, PanelChart } from "./PanelChart.jsx";

// Every card the dashboard can show (CardBoard.jsx), in the sizes LEDGER uses: S is the headline, M adds context, L the full
// picture. A card's figures are the ones the dashboard always had; the bigger sizes only split them up (by status, by month,
// by customer), so they follow the same rules. `tip` explains the figure: how it's counted, with the numbers behind it.

export const fmtMoney = (n) => `$${Math.round(n || 0).toLocaleString()}`;
export const fmtNum = (n) => Number(n || 0).toLocaleString();
export const fmtPct = (n) => (n != null ? `${Math.round(n * 100)}%` : "—");
const compactMoney = (v) => Number(v).toLocaleString("en-CA", { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol", notation: "compact", maximumFractionDigits: 1 });
const compact = (v) => Number(v).toLocaleString("en-CA", { notation: "compact", maximumFractionDigits: 1 });
const OPEN = STAGE_ORDER.filter((s) => !["complete", "lost", "no_bid"].includes(s));

function Choice({ label, value, options, onChange }) {
  return (
    <span className="choice" role="group" aria-label={label} onClick={(e) => e.stopPropagation()}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </span>
  );
}

function Bars({ rows, format, title }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="top-list">
      {title && <span className="stat-caption">{title}</span>}
      {rows.map((r) => (
        <div key={r.key} className="top-row wide">
          <span className="top-name" title={r.name}>{r.name}</span>
          <span className="meter"><span style={{ width: `${(Math.max(0, r.value) / max) * 100}%` }} /></span>
          <span className="top-value">{format(r.value)}{r.note && <span className="cell-muted"> {r.note}</span>}</span>
        </div>
      ))}
    </div>
  );
}

// ---- Months ----

const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const labelOf = (key) => `${NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const lastMonths = (d, count) => (d.summary.by_month || []).slice(-count).map((m) => ({ ...m, label: labelOf(m.key), partial: m.key === thisMonth() }));
const RANGES = [["12", "12 months"], ["24", "24 months"], ["all", "All"]];

function Recent({ d, value, format, what }) {
  const months = lastMonths(d, 12);
  if (!months.length) return null;
  return <MiniColumns months={months} value={value} format={format} caption={`${what} per month, ${months.length === 12 ? "last 12 months" : `${months.length} month${months.length === 1 ? "" : "s"} shown`}`} />;
}

function MonthChart({ d, opts, setOpts, panels, legend, describe }) {
  const range = opts.range || "24";
  const months = lastMonths(d, range === "all" ? 1000 : Number(range));
  if (!months.length) return <p className="card-wait">Nothing in this period.</p>;
  return (
    <>
      <div className="card-controls">
        <Choice label="Months shown" value={range} options={RANGES} onChange={(v) => setOpts({ range: v })} />
        {legend && <Legend names={legend} />}
      </div>
      <PanelChart
        panels={panels(months)} labels={months.map((m) => m.label)} describe={describe} partial={months.findIndex((m) => m.partial)}
        short={months.map((m) => (m.key.endsWith("-01") ? `Jan ${m.key.slice(2, 4)}` : NAMES[Number(m.key.slice(5)) - 1]))}
      />
    </>
  );
}
const countPanel = (title, kind, series) => ({ title, kind, height: 130, floor: 0, format: fmtNum, axisFormat: compact, series });
const moneyPanel = (title, kind, series) => ({ title, kind, height: 130, floor: 0, format: fmtMoney, axisFormat: compactMoney, series });

// ---- Cards ----

function Pipeline({ size, ...d }) {
  const value = d.isValue ? fmtMoney(d.openValue) : fmtNum(d.openCount);
  if (size === "S") return <span className="stat-value">{value}</span>;
  const by = Object.fromEntries((d.summary.by_stage || []).map((r) => [r.stage, r]));
  const rows = OPEN.filter((s) => by[s]).map((s) => ({
    key: s, name: STAGE_LABELS[s], value: d.isValue ? by[s].pipeline_value : by[s].count,
    note: d.isValue ? `· ${fmtNum(by[s].count)} bid${by[s].count === 1 ? "" : "s"}` : null,
  }));
  return (
    <>
      <div>
        <span className="stat-big">{value}</span>
        <span className="stat-caption">{d.isValue ? `across ${fmtNum(d.openCount)} open bids` : `open bids worth ${fmtMoney(d.openValue)}`}</span>
      </div>
      <Bars rows={rows} format={d.isValue ? fmtMoney : fmtNum} />
    </>
  );
}

function WinRate({ size, opts, setOpts, ...d }) {
  const toggle = <Choice label="Win rate" value={d.rateMode} options={[["pipeline", "Pipeline"], ["decided", "Decided"]]} onChange={d.setRateMode} />;
  if (size === "S") return <><span className="stat-value">{fmtPct(d.overallRate)}</span><div className="card-controls">{toggle}</div></>;
  const main = d.isPipeline ? d.pipelineRate : d.decidedRate;
  const other = d.isPipeline ? d.decidedRate : d.pipelineRate;
  const rate = (m) => { const w = d.isValue ? m.won_value : m.won_count, l = d.isValue ? m.lost_value : m.lost_count; return w + l > 0 ? (w / (w + l)) * 100 : null; };
  const pc = (v) => (v == null ? "—" : `${Math.round(v)}%`);
  return (
    <>
      <div className="margin-compare">
        <div><span className="stat-big">{fmtPct(main)}</span><span className="stat-caption">{d.isPipeline ? "pipeline: open bids counted too" : "decided: won and lost only"}</span></div>
        <span className="margin-vs">vs</span>
        <div><span className="stat-big stat-big-muted">{fmtPct(other)}</span><span className="stat-caption">{d.isPipeline ? "decided: won and lost only" : "pipeline: open bids counted too"}</span></div>
      </div>
      <div className="card-controls">{toggle}<span className="stat-caption">The one picked here also rates the customers in the table below.</span></div>
      {size === "M" ? (
        <Recent d={d} value={(m) => rate(m) || 0} format={pc} what="Decided win rate" />
      ) : (
        <MonthChart d={d} opts={opts} setOpts={setOpts} describe="Decided win rate by month"
          panels={(ms) => [{ title: "Decided win rate by month", kind: "line", height: 150, floor: 0, format: pc, axisFormat: pc, series: [{ name: "Win rate", values: ms.map(rate) }] }]} />
      )}
    </>
  );
}

function WonLost({ size, ...d }) {
  const { won, lost, show } = d;
  if (size === "S") return <span className="stat-value">{show(won)} / {show(lost)}</span>;
  return (
    <>
      <div className="margin-compare">
        <div><span className="stat-big">{show(won)}</span><span className="stat-caption">won</span></div>
        <div><span className="stat-big stat-big-muted">{show(lost)}</span><span className="stat-caption">lost</span></div>
      </div>
      {won + lost > 0 && <div className="split-bar"><span className="split-a" style={{ flexGrow: won }} /><span className="split-b" style={{ flexGrow: lost }} /></div>}
      <Recent d={d} value={(m) => (d.isValue ? m.won_value : m.won_count)} format={show} what="Won" />
    </>
  );
}

function Trend({ size, opts, setOpts, ...d }) {
  const lines = (k) => (ms) => [{ name: "Won", values: ms.map((m) => m["won_" + k]) }, { name: "Lost", values: ms.map((m) => m["lost_" + k]) }];
  const count = (ms) => countPanel("Bids decided", "line", lines("count")(ms));
  const value = (ms) => moneyPanel("Value decided", "line", lines("value")(ms));
  return (
    <>
      <MonthChart d={d} opts={size === "M" ? { range: "12", ...opts } : opts} setOpts={setOpts} legend={["Won", "Lost"]} describe="Bids won and lost by month"
        panels={(ms) => (size === "L" ? [count(ms), value(ms)] : [d.isValue ? value(ms) : count(ms)])} />
      <span className="stat-caption">By the day each bid was decided. Bids from the first Procore import have no decision date, so their due date stands in for it.</span>
    </>
  );
}

function Created({ size, opts, setOpts, ...d }) {
  const value = d.isValue ? fmtMoney(d.summary.total_value) : fmtNum(d.summary.total_bids);
  if (size === "S") return <span className="stat-value">{value}</span>;
  return (
    <>
      <div><span className="stat-big">{value}</span><span className="stat-caption">{d.isValue ? `across ${fmtNum(d.summary.valued_count)} bids with a value` : `bids, worth ${fmtMoney(d.summary.total_value)}`}</span></div>
      {size === "M"
        ? <Recent d={d} value={(m) => (d.isValue ? m.created_value : m.created_count)} format={d.show} what="Created" />
        : <MonthChart d={d} opts={opts} setOpts={setOpts} describe="Bids created by month"
            panels={(ms) => [countPanel("Bids created", "bar", [{ name: "Bids", values: ms.map((m) => m.created_count) }]), moneyPanel("Value created", "bar", [{ name: "Value", values: ms.map((m) => m.created_value) }])]} />}
    </>
  );
}

function AvgWon({ size, summary }) {
  const won = summary.avg_won_value, lost = summary.avg_lost_value;
  const text = (v) => (v != null ? fmtMoney(v) : "—");
  if (size === "S") return <span className="stat-value">{text(won)}</span>;
  return (
    <>
      <div><span className="stat-big">{text(won)}</span><span className="stat-caption">average won bid</span></div>
      <Bars format={fmtMoney} title="Compared with" rows={[["won", "Average won bid", won], ["lost", "Average lost bid", lost], ["all", "Average of all bids", summary.avg_bid_value]].filter(([, , v]) => v != null).map(([key, name, value]) => ({ key, name, value }))} />
    </>
  );
}

function Overdue({ size, summary }) {
  const n = summary.overdue_followups;
  const color = n > 0 ? { color: "var(--red)" } : undefined;
  if (size === "S") return <span className="stat-value" style={color}>{fmtNum(n)}</span>;
  const by = Object.fromEntries((summary.overdue_by_stage || []).map((r) => [r.stage, r.count]));
  return (
    <>
      <div><span className="stat-big" style={color}>{fmtNum(n)}</span><span className="stat-caption">open bids past their follow-up date</span></div>
      <Bars format={fmtNum} rows={OPEN.filter((s) => by[s]).map((s) => ({ key: s, name: STAGE_LABELS[s], value: by[s] }))} />
    </>
  );
}

function FollowupsDone({ size, opts, setOpts, ...d }) {
  const n = fmtNum(d.summary.followups_completed);
  if (size === "S") return <span className="stat-value">{n}</span>;
  return (
    <>
      <div><span className="stat-big">{n}</span><span className="stat-caption">logged {d.rangeInfo.phrase}</span></div>
      {size === "M"
        ? <Recent d={d} value={(m) => m.followups} format={fmtNum} what="Logged" />
        : <MonthChart d={d} opts={opts} setOpts={setOpts} describe="Follow-ups logged by month" panels={(ms) => [countPanel("Follow-ups logged", "bar", [{ name: "Follow-ups", values: ms.map((m) => m.followups) }])]} />}
    </>
  );
}

const CUSTOMER_BY = { open: "Still open", won: "Won", created: "Created" };
function Customers({ size, opts, setOpts, ...d }) {
  const by = CUSTOMER_BY[opts.by] ? opts.by : "open";
  const k = `${by}_${d.isValue ? "value" : "count"}`;
  const top = (key, count) => (d.summary.by_company || []).filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, count).map((r) => ({ key: r.id, name: r.name, value: r[key] }));
  const rows = top(k, size === "L" ? 15 : 7);
  return (
    <>
      <div className="card-controls"><Choice label="Rank customers by" value={by} options={Object.entries(CUSTOMER_BY)} onChange={(v) => setOpts({ by: v })} /></div>
      {rows.length ? <Bars rows={rows} format={d.show} /> : <p className="card-wait">No customers to show in this period.</p>}
    </>
  );
}

const VALUE_NOTE = "An Awarded bid counts at its confirmed final value where one was entered, otherwise at its estimate; Lost and still-active bids count at their estimate.";
const STATUS_NOTE = "Judged by when each bid was actually decided (moved to Awarded or Lost), not when it was created. Bids from the one-time historical import have no recorded decision date, so their bid due date stands in for it.";

export const CARDS = [
  {
    id: "pipeline", title: "Open pipeline", sizes: ["S", "M"], Body: Pipeline,
    tip: (d) => <>
      Bids created {d.rangeInfo.phrase} that are still being worked: anything not yet Awarded, Lost or No Bid. Bids archived in Procore count until someone takes them off the pipeline.<br /><br />
      <strong>{fmtNum(d.openCount)} open bids</strong> with a combined estimate of <strong>{fmtMoney(d.openValue)}</strong>. A bid with no estimate yet counts as $0 in the dollar figure.
    </>,
  },
  {
    id: "winrate", title: "Win rate", sizes: ["S", "M", "L"], Body: WinRate,
    tip: (d) => {
      const p = d.pipeline || {}, c = d.decided || {}, by = d.isValue ? "dollar value" : "number of bids";
      return <>
        <strong>Pipeline</strong>: of bids decided {d.rangeInfo.phrase}, plus bids created {d.rangeInfo.phrase} that are still active past qualification (Submitted through Watch List), the share that are wins, by {by}.
        RFQ, Invitation and Estimating Queue aren't counted; {d.archivedNote}.<br />
        {d.show(p.complete)} Awarded ÷ ({d.show(p.complete)} Awarded + {d.show(p.lost)} Lost + {d.show(p.midlate)} still active) = <strong>{fmtPct(d.pipelineRate)}</strong><br /><br />
        <strong>Decided</strong>: only bids that were Awarded or Lost.<br />
        {d.show(c.complete)} ÷ ({d.show(c.complete)} + {d.show(c.lost)}) = <strong>{fmtPct(d.decidedRate)}</strong>
        {d.isValue && <><br /><br />{VALUE_NOTE}</>}<br /><br />{STATUS_NOTE}
      </>;
    },
  },
  {
    id: "trend", title: "Won and lost by month", sizes: ["M", "L"], Body: Trend, chart: true,
    tip: (d) => <>The same won and lost bids as the Won / Lost card ({d.archivedNote}), split by the month each was decided.<br /><br />{VALUE_NOTE}<br /><br />{STATUS_NOTE}</>,
  },
  {
    id: "wonlost", title: "Won / Lost", sizes: ["S", "M"], Body: WonLost,
    tip: (d) => <>Bids decided {d.rangeInfo.phrase}: Awarded and Lost ({d.archivedNote}), counted by {d.isValue ? "dollar value" : "number of bids"}. The same figures sit behind the win rate.<br /><br />{STATUS_NOTE}</>,
  },
  {
    id: "created", title: "Total bids", sizes: ["S", "M", "L"], Body: Created,
    tip: (d) => <>
      Every bid created {d.rangeInfo.phrase}, whatever stage it's in now, including ones still in RFQ or Estimating, and ones already Awarded, Lost or No Bid.<br /><br />
      <strong>{fmtNum(d.summary.total_bids)} bids</strong>, of which {fmtNum(d.summary.valued_count)} have an estimate, totalling <strong>{fmtMoney(d.summary.total_value)}</strong>.
    </>,
  },
  {
    id: "avgbid", title: "Avg bid value", sizes: ["S"], Body: ({ summary }) => <span className="stat-value">{fmtMoney(summary.avg_bid_value)}</span>,
    tip: (d) => <>
      The average estimate across bids created {d.rangeInfo.phrase} that have one. Bids with no estimate yet are left out so they don't drag the average down.<br /><br />
      <strong>{fmtMoney(d.summary.total_value)}</strong> ÷ <strong>{fmtNum(d.summary.valued_count)}</strong> bids with an estimate = <strong>{fmtMoney(d.summary.avg_bid_value)}</strong>.
    </>,
  },
  {
    id: "avgwon", title: "Avg won bid value", sizes: ["S", "M"], Body: AvgWon,
    tip: ({ summary: s, ...d }) => <>
      The average value of a bid Awarded {d.rangeInfo.phrase} ({d.archivedNote}). An Awarded bid counts at its confirmed final value where one was entered, otherwise at its estimate; bids with neither are left out.<br /><br />
      <strong>{fmtMoney(s.pipeline_win_rate_value_components?.complete)}</strong> across <strong>{fmtNum(s.avg_won_value_count)}</strong> won bids with a value = <strong>{s.avg_won_value != null ? fmtMoney(s.avg_won_value) : "—"}</strong>.<br /><br />
      The average <em>lost</em> bid is {s.avg_lost_value != null ? fmtMoney(s.avg_lost_value) : "—"} ({fmtNum(s.avg_lost_value_count)} with a value), which is why winning by number of bids and by dollars give such different rates.
    </>,
  },
  {
    id: "overdue", title: "Overdue follow-ups", sizes: ["S", "M"], Body: Overdue,
    tip: (d) => <>
      Open bids created {d.rangeInfo.phrase} whose follow-up date has passed with nothing done about it. Logging a contact on a bid resets its follow-up date; how many days each stage waits is set on the Follow-up manager tab.<br /><br />
      <strong>{fmtNum(d.summary.overdue_followups)}</strong> overdue right now.
    </>,
  },
  {
    id: "followups", title: "Follow-ups completed", sizes: ["S", "M", "L"], Body: FollowupsDone,
    tip: (d) => <>
      Emails sent to clients, plus calls, meetings and texts, logged on bids {d.rangeInfo.phrase}. It counts every one logged, not only those from the Follow-ups tab.<br /><br />
      <strong>{fmtNum(d.summary.followups_completed)}</strong> logged {d.rangeInfo.phrase}.
    </>,
  },
  {
    id: "customers", title: "Top customers", sizes: ["M", "L"], Body: Customers, chart: true,
    tip: (d) => <>
      The customers with the most, by {d.isValue ? "dollar value" : "number of bids"}. <strong>Still open</strong>: bids created {d.rangeInfo.phrase} that have been submitted and not decided. <strong>Won</strong>: decided {d.rangeInfo.phrase}.
      <strong> Created</strong>: every bid that came in {d.rangeInfo.phrase}. The full list is in the Customers table below.
    </>,
  },
  {
    id: "priority", title: "Priority clients", sizes: ["S"], Body: ({ summary }) => <span className="stat-value">🔥 {fmtNum(summary.hot_leads)}</span>,
    tip: (d) => <>
      Customers currently flagged as priority clients: estimators proceed with their estimates whatever the RFQ scores. This one ignores the period: it's a count of flags in place right now. A flag prompts for renewal at 30 days and clears itself at 37
      unless someone renews it or an admin makes it permanent.<br /><br /><strong>{fmtNum(d.summary.hot_leads)}</strong> flagged.
    </>,
  },
];
export const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));
