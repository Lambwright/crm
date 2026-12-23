import { useMemo, useState } from "react";

// A table the way LEDGER draws its project list: one bordered box, headings you click to sort, thin lines between rows.
// cols: [{ key, label, num, first: "asc" | "desc", get(row), render(row) }]. `scroll` keeps the headings in view on long lists.
export default function DataTable({ cols, rows, rowKey, start, onRow, tall, scroll, empty, children }) {
  const [sort, setSort] = useState(start || null); // null = the order the rows came in
  const sorted = useMemo(() => {
    const col = sort && cols.find((c) => c.key === sort.key);
    if (!col) return rows;
    const get = col.get || ((r) => r[col.key]);
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      const cmp = typeof x === "string" ? x.localeCompare(y) : x - y;
      return sort.dir === "asc" ? cmp : -cmp;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const click = (c) => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.first || (c.num ? "desc" : "asc") }));
  return (
    <div className="table-shell" data-einbau-card="" data-einbau-web="br">
      <div className={"table-wrap" + (scroll ? " table-scroll" : "")}>
        <table className={"table" + (tall ? " tall" : "")}>
          <thead><tr>{cols.map((c) => (
            <th key={c.key} className={c.num ? "num" : undefined} aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
              <button type="button" className={"th-sort" + (sort?.key === c.key ? " is-on" : "")} onClick={() => click(c)}>{c.label}{sort?.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</button>
            </th>
          ))}</tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={rowKey(r)} className={onRow ? "row-click" : undefined} onClick={onRow ? () => onRow(r) : undefined}>
                {cols.map((c) => <td key={c.key} className={c.num ? "num" : "wrap"}>{c.render ? c.render(r) : r[c.key]}</td>)}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={cols.length} className="empty-state wrap">{empty}</td></tr>}
          </tbody>
          {children}
        </table>
      </div>
    </div>
  );
}
