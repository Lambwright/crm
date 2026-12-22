// A small Excel (.xlsx) writer for exports, so the site doesn't need a spreadsheet library. Plain cells.
// buildXlsx([{ name, columns, rows, headerRow, filterRows }]): headerRow is frozen and gets Excel's filter buttons.
//   columns: [{ width }]
//   rows: arrays of cells. A cell is null or { v, t, fill, color, bold, wrap }, where t is "text" (default), "money",
//   "int", "date" ("YYYY-MM-DD") or "formula" (v is the formula, `cached` the number to show until Excel recalculates).
const enc = new TextEncoder();
// eslint-disable-next-line no-control-regex
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const colName = (i) => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const serial = (d) => Math.round((Date.parse(d + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 86400000);

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// An uncompressed zip, which is all an .xlsx file is.
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(extra ? 46 : 30));
      let p = 0;
      const u16 = (x) => { v.setUint16(p, x, true); p += 2; }, u32 = (x) => { v.setUint32(p, x, true); p += 4; };
      u32(sig); if (extra) u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(crc); u32(data.length); u32(data.length); u16(n.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(v.buffer);
    };
    central.push(head(0x02014b50, true), n);
    const local = head(0x04034b50, false);
    parts.push(local, n, data);
    offset += local.length + n.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function buildXlsx(sheets) {
  const fonts = [], fills = [], xfs = [];
  const idx = (list, x) => { let i = list.indexOf(x); if (i === -1) i = list.push(x) - 1; return i; };
  const font = (c) => `<font>${c.bold ? "<b/>" : ""}<sz val="10"/><color rgb="FF${c.color || "000000"}"/><name val="Arial"/></font>`;
  idx(fonts, font({}));
  fills.push('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>');
  const NUM = { money: 164, date: 165, formula: 164, int: 1 };
  const style = (c) => {
    const fi = c.fill ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${c.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    return idx(xfs, `<xf numFmtId="${NUM[c.t] || 0}" fontId="${idx(fonts, font(c))}" fillId="${fi}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${c.wrap ? ' wrapText="1"' : ""}/></xf>`);
  };
  const cell = (c, ref) => {
    if (!c) return "";
    const s = style(c), empty = c.v === null || c.v === undefined || c.v === "";
    if (empty) return `<c r="${ref}" s="${s}"/>`;
    if (c.t === "formula") return `<c r="${ref}" s="${s}"><f>${esc(c.v)}</f><v>${Number(c.cached) || 0}</v></c>`;
    if (c.t === "money" || c.t === "int") return `<c r="${ref}" s="${s}"><v>${Number(c.v)}</v></c>`;
    if (c.t === "date") return `<c r="${ref}" s="${s}"><v>${serial(c.v)}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(c.v).slice(0, 32000))}</t></is></c>`;
  };
  const bodyOf = (rows) => rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => cell(c, colName(j) + (i + 1))).join("")}</row>`).join("");
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006/relationships", T = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const rangeOf = ({ columns, rows, headerRow, filterRows }) => `A${headerRow}:${colName(columns.length - 1)}${Math.max(filterRows || rows.length, headerRow)}`;
  const parts = sheets.map((sh, i) => {
    const pane = sh.headerRow ? `<sheetViews><sheetView${i ? "" : ' tabSelected="1"'} workbookViewId="0"><pane ySplit="${sh.headerRow}" topLeftCell="A${sh.headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
    const cols = sh.columns.map((c, k) => `<col min="${k + 1}" max="${k + 1}" width="${c.width}" customWidth="1"/>`).join("");
    return [`xl/worksheets/sheet${i + 1}.xml`, `${X}<worksheet xmlns="${M}">${pane}<cols>${cols}</cols><sheetData>${bodyOf(sh.rows)}</sheetData>${sh.headerRow ? `<autoFilter ref="${rangeOf(sh)}"/>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape"/></worksheet>`];
  });
  const names = sheets.map((sh, i) => (sh.headerRow ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(sh.name)}'!${rangeOf(sh).replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>` : "")).join("");
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="${T}styles+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${names ? `<definedNames>${names}</definedNames>` : ""}<calcPr calcId="0" fullCalcOnLoad="1"/></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${P}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ...parts,
    ["xl/styles.xml", `${X}<styleSheet xmlns="${M}"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="2"><border/><border>${["left", "right", "top", "bottom"].map((b) => `<${b} style="thin"><color rgb="FFD0D0D0"/></${b}>`).join("")}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs></styleSheet>`],
  ]);
}

export function saveBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
