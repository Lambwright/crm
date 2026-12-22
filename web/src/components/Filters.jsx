import { useEffect, useRef, useState } from "react";

// The filter bar, panel, tick-box dropdown and Export menu work and look the way they do on LEDGER's dashboard
// (LEDGER portfolio/src/components: Filters, MultiSelect, ExportMenu), so the apps feel the same. Change them together.

// Closes a menu on a click outside it or on Escape.
function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return [open, setOpen, ref];
}

// A field label with an explanation on hover or keyboard focus.
export function Field({ label, tip, children }) {
  return (
    <div className="filter-field">
      <span className="filter-label">
        {label}
        {tip && <span className="tip" tabIndex={0} role="note" aria-label={tip} data-tip={tip}>?</span>}
      </span>
      {children}
    </div>
  );
}

// applied: [[label, value]], shown as chips whether the panel is open or not.
export function FilterToggle({ open, onToggle, applied, onClear }) {
  return (
    <div className="filter-bar">
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} aria-controls="filter-panel" onClick={onToggle}>
        Filters{applied.length > 0 ? ` (${applied.length})` : ""} {open ? "▴" : "▾"}
      </button>
      {applied.length > 0 && (
        <>
          <span className="filter-applied">
            {applied.map(([label, value]) => <span key={label} className="filter-chip" title={value}><b>{label}</b> {value}</span>)}
          </span>
          <button type="button" className="link-btn" onClick={onClear}>Reset</button>
        </>
      )}
    </div>
  );
}

const FIND_FROM = 13; // options before a "Find" box is worth having

// Tick as many as you like; nothing ticked means "all". options: [[value, label]]. `many`: "customers", for "3 customers".
export function MultiSelect({ label, many, allLabel, options, selected, onChange }) {
  const [open, setOpen, ref] = useMenu();
  const [find, setFind] = useState("");
  const toggle = (v) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const summary = selected.length === 0 ? allLabel : selected.length === 1 ? options.find(([v]) => v === selected[0])?.[1] || selected[0] : `${selected.length} ${many}`;
  const q = find.trim().toLowerCase();
  const listed = q ? options.filter(([, text]) => text.toLowerCase().includes(q)) : options;
  return (
    <div className="multi-select" ref={ref}>
      <button type="button" className={`multi-select-toggle${selected.length ? " is-filtered" : ""}`} aria-haspopup="true" aria-expanded={open} aria-label={`${label}: ${summary}`} onClick={() => { setFind(""); setOpen((v) => !v); }}>
        <span className="multi-select-summary">{summary}</span>
        <span className="multi-select-caret">▾</span>
      </button>
      {open && (
        <div className="multi-select-menu" role="group" aria-label={label}>
          {options.length >= FIND_FROM && <div className="multi-select-find"><input autoFocus placeholder="Find" aria-label={`Find in ${many}`} value={find} onChange={(e) => setFind(e.target.value)} /></div>}
          <div className="multi-select-list">
            {listed.map(([v, text]) => (
              <label key={v} className="multi-select-option">
                <input type="checkbox" checked={selected.includes(v)} onChange={() => toggle(v)} />
                <span>{text}</span>
              </label>
            ))}
            {!listed.length && <div className="multi-select-option">None found</div>}
          </div>
          <div className="multi-select-footer">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])} disabled={selected.length === 0}>Clear</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ExportMenu({ disabled, onExcel, onPdf }) {
  const [open, setOpen, ref] = useMenu();
  const pick = (fn) => () => { setOpen(false); fn(); };
  return (
    <div className="menu-wrap" ref={ref}>
      <button type="button" className="btn btn-ghost btn-sm" aria-haspopup="true" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>Export ▾</button>
      {open && (
        <div className="export-menu">
          <button type="button" onClick={pick(() => onPdf("landscape"))}>PDF, landscape<small>The list as shown, with contacts and notes</small></button>
          <button type="button" onClick={pick(() => onPdf("portrait"))}>PDF, portrait<small>Without contacts and notes</small></button>
          <button type="button" onClick={pick(onExcel)}>Excel<small>The follow-up sheet, plus the filters applied</small></button>
        </div>
      )}
    </div>
  );
}
