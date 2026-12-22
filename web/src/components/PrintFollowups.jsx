import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { STAGE_LABELS } from "../stages.js";
import { flagLabel, flagOf } from "../flags.js";
import { BIG_VALUE, contactOf, dayStr, localDay, ownerOf, valueOf } from "../followupList.js";

// Export as PDF, the way LEDGER does it: laid out page by page in CRM's own look, then handed to the browser's "Save as PDF".
const SHEET = { landscape: [1056, 816], portrait: [816, 1056] }; // US Letter at 96 dpi
const PAD = 30, TOP_H = 44, FILTERS_H = 44, HEAD_H = 28, ROW_H = 38;

export default function PrintFollowups({ orientation, title, bids, applied, sortLabel, total, nameOf, money, onDone }) {
  const [w, h] = SHEET[orientation];
  const wide = orientation === "landscape";
  const perPage = Math.floor((h - 2 * PAD - TOP_H - FILTERS_H - HEAD_H) / ROW_H);
  const pages = [];
  for (let i = 0; i < bids.length; i += perPage) pages.push(bids.slice(i, i + perPage));
  const printed = new Date().toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
  const finish = useRef(onDone);
  useEffect(() => { finish.current = onDone; });

  useEffect(() => {
    const previous = document.title;
    let cancelled = false;
    const done = () => { if (!cancelled) finish.current(); };
    window.addEventListener("afterprint", done);
    (async () => {
      await document.fonts?.ready;
      await new Promise((r) => setTimeout(r, 200));
      if (cancelled) return;
      document.title = title; // the PDF's suggested file name
      window.print();
    })();
    return () => { cancelled = true; document.title = previous; window.removeEventListener("afterprint", done); };
  }, [title]);

  return createPortal(
    <div className="print-root">
      <style>{`@page { size: letter ${orientation}; margin: 0; }`}</style>
      {pages.map((rows, p) => (
        <div className="sheet" key={p} style={{ width: w, height: h, padding: PAD }}>
          <div className="sheet-head">
            <span className="sheet-brand">CRM</span>
            <span>Bid follow-up · {bids.length} bid{bids.length === 1 ? "" : "s"} · {total} · {printed}</span>
            <span>Page {p + 1} of {pages.length}</span>
          </div>
          <div className="sheet-filters" style={{ height: FILTERS_H - 8 }}>
            <b>Filters</b>{applied.length ? applied.map(([label, value]) => <span key={label}>{label}: {value}</span>) : <span>None</span>}
            <span>Sorted by: {sortLabel}</span>
          </div>
          <table className="sheet-table">
            <colgroup><col style={{ width: wide ? 270 : 300 }} /><col style={{ width: 78 }} /><col style={{ width: 72 }} /><col style={{ width: 72 }} /><col style={{ width: 76 }} /><col style={{ width: 92 }} />{wide && <><col style={{ width: 140 }} /><col /></>}</colgroup>
            <thead><tr style={{ height: HEAD_H }}><th>Project</th><th className="num">Value</th><th>Last email</th><th>Last call</th><th>Next follow-up</th><th>Owner</th>{wide && <><th>Contact</th><th>Latest note</th></>}</tr></thead>
            <tbody>
              {rows.map((b) => {
                const f = flagOf(b), v = valueOf(b), c = contactOf(b), owner = ownerOf(b);
                return (
                  <tr key={b.id} style={{ height: ROW_H, ...(f ? { "--fl": f.rgb } : {}) }} className={f ? "flagged" + (f.important ? " important" : "") : ""}>
                    <td><div className="sheet-line"><b>{b.project_name}</b></div><div className="sheet-line sheet-sub">{f && !f.plain && <b className="fu-flag">{flagLabel(b)} · </b>}{STAGE_LABELS[b.stage]} · {b.company_name || "no client"}</div></td>
                    <td className="num" style={v >= BIG_VALUE ? { color: "#8FD67A", fontWeight: 700 } : undefined}>{v === null ? "—" : money(v)}</td>
                    <td>{localDay(b.last_email_at) || "—"}</td>
                    <td>{localDay(b.last_call_at) || "—"}</td>
                    <td>{dayStr(b.next_action_date) || "not set"}</td>
                    <td><div className="sheet-line">{owner ? nameOf(owner) : "unassigned"}</div></td>
                    {wide && <><td><div className="sheet-line">{c.name || "—"}</div><div className="sheet-line sheet-sub">{c.email || c.phone || ""}</div></td><td><div className="sheet-note">{b.latest_note || ""}</div></td></>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>,
    document.body
  );
}
