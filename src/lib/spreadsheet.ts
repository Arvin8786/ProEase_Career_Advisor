/**
 * Shows an uploaded Excel file the way it was made (cell fills, fonts,
 * borders, merged cells, column widths, every sheet) and fills it in place
 * from the profile. Filling only changes cell values, so the original
 * formatting survives when the file is saved or downloaded.
 */
import { ANSWER_KEYS, matchProfileField, matchQuestion, valueForLabel, normaliseLabel, OTHER_PERSON, PROFILE_FIELD_LABELS, type ProfileFieldKey, type ProfileFieldValues } from './formFieldMatching';

const ANSWER_SET = new Set<ProfileFieldKey>(ANSWER_KEYS);
export const MAX_RENDER_ROWS = 400;
export const MAX_RENDER_COLS = 60;

export interface CellView { text: string; css: string; rowSpan: number; colSpan: number; address: string }
export interface RowView { height: number; cells: Array<CellView | null> }
export interface SheetView { name: string; colWidths: number[]; rows: RowView[]; truncated: boolean }
export interface SheetGap { key: ProfileFieldKey; label: string; sheet: string; address: string }
export interface SheetFill { sheet: string; address: string; value: string; label: string; key: ProfileFieldKey }

/** Office's default colour theme, used when a cell colour is given as a theme index. */
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];

function shade(hex: string, tint = 0): string {
  const n = parseInt(hex, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint));
  return `#${ch.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

function colour(c: any): string | undefined {
  if (!c) return undefined;
  if (typeof c.argb === 'string' && c.argb.length >= 6) return `#${c.argb.slice(-6)}`;
  if (typeof c.theme === 'number') return shade(THEME[c.theme] ?? '000000', c.tint || 0);
  return undefined;
}

const BORDER_WIDTH: Record<string, string> = { thin: '1px', hair: '1px', medium: '2px', thick: '3px', double: '3px', dotted: '1px', dashed: '1px' };

function borderCss(side: string, b: any): string {
  if (!b || !b.style) return '';
  const style = b.style === 'dotted' ? 'dotted' : b.style === 'dashed' ? 'dashed' : b.style === 'double' ? 'double' : 'solid';
  return `border-${side}:${BORDER_WIDTH[b.style] || '1px'} ${style} ${colour(b.color) || '#000'};`;
}

export function cellCss(cell: any): string {
  const css: string[] = [];
  const f = cell.font || {};
  if (f.bold) css.push('font-weight:700');
  if (f.italic) css.push('font-style:italic');
  if (f.underline) css.push('text-decoration:underline');
  if (f.size) css.push(`font-size:${Math.round(f.size * 1.333)}px`);
  if (f.name) css.push(`font-family:'${String(f.name).replace(/['"<>;]/g, '')}',Arial,sans-serif`);
  const fc = colour(f.color);
  if (fc) css.push(`color:${fc}`);
  const fill = cell.fill;
  if (fill?.type === 'pattern' && fill.pattern === 'solid') {
    const bg = colour(fill.fgColor);
    if (bg) css.push(`background:${bg}`);
  }
  const a = cell.alignment || {};
  if (a.horizontal && a.horizontal !== 'general') css.push(`text-align:${a.horizontal === 'centerContinuous' ? 'center' : a.horizontal}`);
  css.push(`vertical-align:${a.vertical === 'middle' ? 'middle' : a.vertical === 'top' ? 'top' : 'bottom'}`);
  css.push(a.wrapText ? 'white-space:pre-wrap' : 'white-space:nowrap;overflow:hidden;text-overflow:clip');
  const bd = cell.border || {};
  css.push([borderCss('top', bd.top), borderCss('right', bd.right), borderCss('bottom', bd.bottom), borderCss('left', bd.left)].join(''));
  return css.filter(Boolean).join(';').replace(/;;+/g, ';');
}

function cellText(cell: any): string {
  try {
    const t = cell.text;
    return typeof t === 'string' ? t : t == null ? '' : String(t);
  } catch {
    return '';
  }
}

/** Turns one worksheet into plain data a page can draw. */
export function sheetToView(ws: any): SheetView {
  const totalRows = Math.max(ws.rowCount || 0, ws.actualRowCount || 0);
  const totalCols = Math.max(ws.columnCount || 0, ws.actualColumnCount || 0);
  const rowsN = Math.min(totalRows, MAX_RENDER_ROWS);
  const colsN = Math.min(totalCols, MAX_RENDER_COLS);
  const colWidths: number[] = [];
  for (let c = 1; c <= colsN; c++) {
    const col = ws.getColumn(c);
    colWidths.push(col?.hidden ? 0 : Math.round(((col?.width ?? 8.43) * 7) + 5));
  }
  // Merged ranges: the top-left cell carries the span, the rest are skipped.
  const spans = new Map<string, { rows: number; cols: number }>();
  const covered = new Set<string>();
  const merges: Record<string, any> = ws._merges || {};
  for (const m of Object.values(merges)) {
    const model = (m as any).model || m;
    const { top, left, bottom, right } = model;
    if (!top || !left) continue;
    spans.set(`${top},${left}`, { rows: bottom - top + 1, cols: right - left + 1 });
    for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) if (r !== top || c !== left) covered.add(`${r},${c}`);
  }
  const rows: RowView[] = [];
  for (let r = 1; r <= rowsN; r++) {
    const row = ws.getRow(r);
    const cells: Array<CellView | null> = [];
    for (let c = 1; c <= colsN; c++) {
      if (covered.has(`${r},${c}`)) { cells.push(null); continue; }
      const cell = row.getCell(c);
      const span = spans.get(`${r},${c}`);
      cells.push({
        text: cellText(cell), css: cellCss(cell), address: cell.address,
        rowSpan: Math.min(span?.rows || 1, rowsN - r + 1), colSpan: Math.min(span?.cols || 1, colsN - c + 1),
      });
    }
    rows.push({ height: row.hidden ? 0 : Math.round((row.height || 15) * 1.333), cells });
  }
  return { name: ws.name, colWidths, rows, truncated: totalRows > rowsN || totalCols > colsN };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HTML for one sheet. Every piece of text is escaped. `filled` addresses get a highlight. */
export function sheetViewToHtml(view: SheetView, filled: Set<string> = new Set(), editable = false): string {
  const GUTTER = 34;
  const cols = (editable ? `<col style="width:${GUTTER}px">` : '') + view.colWidths.map(w => `<col style="width:${w}px">`).join('');
  const letter = (i: number) => { let n = i + 1, out = ''; while (n > 0) { out = String.fromCharCode(65 + ((n - 1) % 26)) + out; n = Math.floor((n - 1) / 26); } return out; };
  const gripStyle = 'position:absolute;background:transparent';
  const head = editable
    ? `<thead><tr style="height:22px"><th style="background:#f1f5f4;border:1px solid #cbd5d1"></th>${view.colWidths.map((_, i) =>
        `<th data-col="${i + 1}" style="position:relative;background:#f1f5f4;border:1px solid #cbd5d1;font-weight:600;color:#475569;user-select:none">${letter(i)}<span data-grip="col" data-index="${i + 1}" title="Drag to change width" style="${gripStyle};top:0;right:-3px;width:7px;height:100%;cursor:col-resize;z-index:2"></span></th>`).join('')}</tr></thead>`
    : '';
  const body = view.rows.map((row, ri) => {
    const tds = row.cells.map(cell => {
      if (!cell) return '';
      const attrs = `${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''}${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''}`;
      const hi = filled.has(cell.address) ? ';background:#d9f2e6;outline:2px solid #2b8770;outline-offset:-2px' : '';
      return `<td${attrs}${editable ? ' contenteditable="plaintext-only" spellcheck="false"' : ''} data-cell="${cell.address}" style="${esc(cell.css)}${hi};padding:2px 4px">${esc(cell.text)}</td>`;
    }).join('');
    const gutter = editable
      ? `<th data-row="${ri + 1}" style="position:relative;background:#f1f5f4;border:1px solid #cbd5d1;font-weight:500;color:#64748b;user-select:none">${ri + 1}<span data-grip="row" data-index="${ri + 1}" title="Drag to change height" style="${gripStyle};left:0;bottom:-3px;width:100%;height:7px;cursor:row-resize;z-index:2"></span></th>`
      : '';
    return `<tr data-r="${ri + 1}" style="height:${row.height}px">${gutter}${tds}</tr>`;
  }).join('');
  const width = view.colWidths.reduce((a, b) => a + b, 0) + (editable ? GUTTER : 0);
  return `<table style="border-collapse:collapse;table-layout:fixed;width:${width}px;font:13px Arial,sans-serif;background:#fff"><colgroup>${cols}</colgroup>${head}<tbody>${body}</tbody></table>`;
}

export async function loadWorkbook(bytes: Uint8Array | ArrayBuffer, fileName = ''): Promise<any> {
  const ExcelJS: any = (await import('exceljs')).default ?? (await import('exceljs'));
  let data: any = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // Old .xls files are converted first; their cell styling cannot be kept.
  if (/\.(xls|csv)$/i.test(fileName) || (data[0] === 0xd0 && data[1] === 0xcf)) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(data, { type: 'array' });
    data = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  return wb;
}

export async function workbookToBytes(wb: any): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const textOf = (ws: any, r: number, c: number): string => {
  if (r < 1 || c < 1) return '';
  return cellText(ws.getRow(r).getCell(c)).trim();
};

const isBlankMark = (t: string) => /^[\s_.…-]*$/.test(t);

/** Last column of the merged range a cell starts, so "right of the label" skips merged label space. */
function rightEdge(ws: any, r: number, c: number): number {
  const cell = ws.getRow(r).getCell(c);
  const master = cell.master || cell;
  let edge = c;
  const merges: Record<string, any> = ws._merges || {};
  for (const m of Object.values(merges)) {
    const model = (m as any).model || m;
    if (model.top <= r && r <= model.bottom && model.left <= c && c <= model.right) edge = Math.max(edge, model.right);
  }
  return Math.max(edge, master.col || c);
}

function hasMergeStartingBelow(ws: any, r: number, c: number): number {
  const merges: Record<string, any> = ws._merges || {};
  for (const m of Object.values(merges)) {
    const model = (m as any).model || m;
    if (model.top <= r && r <= model.bottom && model.left <= c && c <= model.right) return model.bottom;
  }
  return r;
}

/**
 * Finds label cells ("Name", "Phone:", "Address: ____") and the empty cell
 * beside or beneath each one where its answer belongs. Header rows with
 * several labels are filled underneath. Nothing is invented: only profile
 * values are used, and filled cells are never overwritten.
 */
export interface RefereeDetails { name?: string; position?: string; company?: string; email?: string; phone?: string; relationship?: string }

const REFEREE_HEADING = /^(referees?|references?|character referees?)$/;

/** A short ALL-CAPS cell that names a section ("REFEREES", "DECLARATION"), not a label or an answer. */
function isHeadingCell(t: string): boolean {
  const letters = t.replace(/[^A-Za-z]/g, '');
  return letters.length >= 5 && letters === letters.toUpperCase() && t.length <= 40 && !/[:_]/.test(t)
    && !/^(yes|no|n\/a)\b/i.test(t) && !matchProfileField(t);
}

function refereeSlot(label: string): { slot: keyof RefereeDetails; key: ProfileFieldKey } | null {
  const l = normaliseLabel(label);
  if (/\b(relation|relationship)\b/.test(l)) return { slot: 'relationship', key: 'refereeRelationship' };
  if (/\b(e mail|email)\b/.test(l)) return { slot: 'email', key: 'email' };
  if (/\b(contact|phone|tel|telephone|mobile|hp)\b/.test(l)) return { slot: 'phone', key: 'phone' };
  if (/\b(occupation|position|designation|job)\b/.test(l)) return { slot: 'position', key: 'jobTitle' };
  if (/\b(company|employer|organi[sz]ation)\b/.test(l)) return { slot: 'company', key: 'company' };
  if (/\bname\b/.test(l)) return { slot: 'name', key: 'fullName' };
  return null;
}

const EMERGENCY = /\b(emergency|next of kin|kin)\b/;

function emergencySlot(label: string): ProfileFieldKey | null {
  const l = normaliseLabel(label);
  if (/\b(relation|relationship)\b/.test(l)) return 'emergencyRelationship';
  if (/\b(contact|phone|tel|telephone|mobile|hp)\b/.test(l)) return 'emergencyPhone';
  if (/\baddress\b/.test(l)) return 'emergencyAddress';
  if (/\bname\b/.test(l)) return 'emergencyName';
  return null;
}

/**
 * `gaps` (optional) collects labels that were recognised but have no saved
 * answer yet, so the page can ask for them once.
 */
export function planSheetFills(wb: any, values: ProfileFieldValues, referees: RefereeDetails[] = [], gaps: SheetGap[] = []): SheetFill[] {
  const fills: SheetFill[] = [];
  wb.eachSheet((ws: any) => {
    const rowsN = Math.min(Math.max(ws.rowCount || 0, ws.actualRowCount || 0), MAX_RENDER_ROWS);
    const colsN = Math.min(Math.max(ws.columnCount || 0, ws.actualColumnCount || 0), MAX_RENDER_COLS);
    const taken = new Set<string>();
    const usedKeys = new Set<ProfileFieldKey>();
    let otherPersonSection = false;
    // A heading cell such as REFEREES covers its own column and everything to its right, so it can sit beside other questions.
    let region: { kind: 'other' | 'referee' | 'emergency'; col: number; names: number } | null = null;
    let emergencyMode = false;
    for (let r = 1; r <= rowsN; r++) {
      const texts: Array<{ c: number; t: string }> = [];
      for (let c = 1; c <= colsN; c++) { const t = textOf(ws, r, c); if (t) texts.push({ c, t }); }
      // A lone heading such as "Emergency contact" starts a section about another person.
      const lone = texts.length === 1 && !/[:_]/.test(texts[0].t) && texts[0].t.length < 50 ? texts[0] : null;
      if (lone) {
        const loneNorm = normaliseLabel(lone.t);
        const isSlotLabel = !!(matchProfileField(lone.t) || emergencySlot(lone.t) || refereeSlot(lone.t) || matchQuestion(lone.t));
        if (EMERGENCY.test(loneNorm) || REFEREE_HEADING.test(loneNorm) || OTHER_PERSON.test(loneNorm) || !isSlotLabel) {
          emergencyMode = EMERGENCY.test(loneNorm);
          region = REFEREE_HEADING.test(loneNorm) ? { kind: 'referee', col: lone.c, names: 0 } : null;
          otherPersonSection = !region && !emergencyMode && OTHER_PERSON.test(loneNorm);
          continue;
        }
      }
      const matches = texts.map(x => ({ ...x, key: matchProfileField(x.t.replace(/:\s*$/, '')) })).filter(x => x.key);
      const isHeaderRow = matches.length >= 3 && matches.every(m => !/:\s*\S/.test(m.t));
      const fillRight = (c: number, labelText: string, key: ProfileFieldKey, value: string | undefined): boolean => {
        const target = ws.getRow(r).getCell(rightEdge(ws, r, c) + 1);
        const existing = cellText(target).trim();
        if ((existing && !isBlankMark(existing)) || (target.master || target).address !== target.address || taken.has(`${ws.name}!${target.address}`)) return false;
        if (!value) { gaps.push({ key, label: labelText, sheet: ws.name, address: target.address }); return false; }
        fills.push({ sheet: ws.name, address: target.address, value, label: labelText, key });
        taken.add(`${ws.name}!${target.address}`);
        return true;
      };
      for (const { c, t } of texts) {
        const norm = normaliseLabel(t);
        if (isHeadingCell(t) || (!/[:_]/.test(t) && t.length < 25 && (REFEREE_HEADING.test(norm) || OTHER_PERSON.test(norm)) && t.split(/\s+/).length <= 3)) {
          if (REFEREE_HEADING.test(norm)) { region = { kind: 'referee', col: c, names: 0 }; continue; }
          if (OTHER_PERSON.test(norm)) { region = { kind: EMERGENCY.test(norm) ? 'emergency' : 'other', col: c, names: 0 }; continue; }
          if (region && c <= region.col) region = null;
          continue;
        }
        const inRegion = !!region && c >= region.col;
        if ((emergencyMode && !region) || (inRegion && region!.kind === 'emergency')) {
          const labelText = t.replace(/:\s*$/, '').trim();
          const slot = labelText.split(/\s+/).length <= 4 ? emergencySlot(labelText) : null;
          if (slot) fillRight(c, labelText, slot, values[slot]);
          continue;
        }
        if (inRegion && region!.kind === 'referee') {
          const labelText = t.replace(/:\s*$/, '').trim();
          const slotInfo = labelText.split(/\s+/).length <= 4 ? refereeSlot(labelText) : null;
          if (slotInfo) {
            if (slotInfo.slot === 'name') region!.names++;
            const ref = referees[region!.names - 1];
            if (ref) fillRight(c, labelText, slotInfo.key, ref[slotInfo.slot]);
          }
          continue;
        }
        if (inRegion && region!.kind === 'other') continue;
        // Label and blank in one cell: "Address: ________"
        const inline = t.match(/^(.{2,60}?)\s*:\s*(?:[_.…-]{2,})?\s*$/) || t.match(/^(.{2,60}?)\s*[_.…]{3,}\s*$/);
        const labelText = (inline ? inline[1] : t.replace(/:\s*$/, '')).trim();
        const isQuestion = labelText.split(/\s+/).length > 6;
        const key = (isQuestion ? null : matchProfileField(labelText)) || matchQuestion(t);
        if (!key || usedKeys.has(key) || otherPersonSection) continue;
        if (!values[key]) {
          // Recognised but nothing saved yet: remember it so the page can ask once.
          const target = ws.getRow(r).getCell(rightEdge(ws, r, c) + 1);
          const free = !cellText(target).trim() || isBlankMark(cellText(target).trim());
          if (free && ANSWER_SET.has(key) && !gaps.some(g => g.key === key)) gaps.push({ key, label: labelText, sheet: ws.name, address: target.address });
          continue;
        }
        const value = valueForLabel(key, labelText, values)!;
        const cell = ws.getRow(r).getCell(c);
        if (inline && /[_.…]{3,}/.test(t)) {
          fills.push({ sheet: ws.name, address: cell.address, value: `${labelText}: ${value}`, label: labelText, key });
          usedKeys.add(key); taken.add(`${ws.name}!${cell.address}`);
          continue;
        }
        const pick = (rr: number, cc: number): string | null => {
          const target = ws.getRow(rr).getCell(cc);
          const master = target.master || target;
          if (master.address !== target.address) return null; // inside a merged block, not its start
          const existing = cellText(target).trim();
          if (existing && !isBlankMark(existing)) return null;
          const id = `${ws.name}!${target.address}`;
          if (taken.has(id)) return null;
          return target.address;
        };
        let address: string | null = null;
        if (!isHeaderRow) {
          const next = rightEdge(ws, r, c) + 1;
          if (next <= colsN + 1) address = pick(r, next);
        }
        if (!address) {
          const below = hasMergeStartingBelow(ws, r, c) + 1;
          if (below <= rowsN + 1 && (isHeaderRow || !textOf(ws, r, rightEdge(ws, r, c) + 1))) address = pick(below, c);
        }
        if (!address) continue;
        fills.push({ sheet: ws.name, address, value, label: labelText, key });
        usedKeys.add(key); taken.add(`${ws.name}!${address}`);
      }
    }
  });
  return fills;
}

/** Writes the planned values into the workbook, keeping each cell's formatting. */
export function applySheetFills(wb: any, fills: SheetFill[]): void {
  for (const f of fills) {
    const ws = wb.getWorksheet(f.sheet);
    if (ws) ws.getCell(f.address).value = f.value;
  }
}

/** Plain-language summary of what was filled and what the profile could not supply. */
export function describeSheetFills(fills: SheetFill[]): string {
  if (!fills.length) return "I couldn't find any boxes in this sheet that match your profile details.";
  const names = [...new Set(fills.map(f => PROFILE_FIELD_LABELS[f.key].toLowerCase()))];
  return `Filled ${fills.length} ${fills.length === 1 ? 'cell' : 'cells'} (${names.slice(0, 5).join(', ')}${names.length > 5 ? ' and more' : ''}). Check them, then save or download.`;
}
