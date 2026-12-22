/**
 * Fills forms that are built from boxes and tables: the label sits in one
 * cell and the answer belongs inside the same cell (below the label), or a
 * header row names the columns and the rows underneath are empty cells.
 *
 * Works from two things any PDF or scan gives us: where the printed words are,
 * and where the ruled lines are (found from the rendered page image). Text is
 * fitted inside its cell by shrinking and wrapping.
 */
import type { Education, Experience, UserProfile } from '@/types';
import { matchProfileField, normaliseLabel, valueForLabel, type LabelCandidate, type ProfileFieldKey, type ProfileFieldValues } from './formFieldMatching';

export interface HRule { y: number; x0: number; x1: number }
export interface VRule { x: number; y0: number; y1: number }
export interface PageRules { h: HRule[]; v: VRule[] }
export interface PixelData { data: ArrayLike<number>; width: number; height: number }

/** Finds long dark horizontal and vertical lines (table borders). Coordinates are percent of the page. */
export function detectRules(img: PixelData, options: { minLenPct?: number; dark?: number } = {}): PageRules {
  const { width: w, height: h, data } = img;
  // Paper in a photo is grey, not white: judge "dark" against the page's own background.
  const lum = (i: number) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  const samples: number[] = [];
  const sampleStep = Math.max(1, Math.floor((w * h) / 20000));
  for (let p = 0; p < w * h; p += sampleStep) samples.push(lum(p * 4));
  samples.sort((a, b) => a - b);
  const background = samples.length ? samples[Math.floor(samples.length * 0.75)] : 255;
  const dark = options.dark ?? Math.max(95, Math.min(150, background - 100));
  const maxGap = Math.max(2, Math.round(w / 300));
  const minLen = Math.max(8, Math.round(w * (options.minLenPct ?? 6) / 100));
  const ink = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (data[i + 3] <= 40) return 0;
    return Math.max(0, background - lum(i));
  };
  const need = background - dark;
  // A thin line drawn between two pixel rows (or columns) shows as two grey
  // ones; together they hold as much ink as one dark pixel.
  const darkH = (x: number, y: number) => {
    const a = ink(x, y);
    if (a > need) return true;
    // Only a thin stroke with clear space above and below counts, so the
    // bottoms of letters don't join into a line.
    return y > 0 && y + 2 < h && a > need * 0.3 && a + ink(x, y + 1) > need && ink(x, y - 1) < need * 0.3 && ink(x, y + 2) < need * 0.3;
  };
  const darkV = (x: number, y: number) => {
    const a = ink(x, y);
    if (a > need) return true;
    return x > 0 && x + 2 < w && a > need * 0.3 && a + ink(x + 1, y) > need && ink(x - 1, y) < need * 0.3 && ink(x + 2, y) < need * 0.3;
  };
  const rawH: Array<{ y: number; x0: number; x1: number }> = [];
  for (let y = 0; y < h; y++) {
    let start = -1, gap = 0;
    for (let x = 0; x <= w; x++) {
      const d = x < w && darkH(x, y);
      if (d) { if (start < 0) start = x; gap = 0; }
      else if (start >= 0) {
        gap++;
        if (gap > maxGap || x === w) { const end = x - gap; if (end - start >= minLen) rawH.push({ y, x0: start, x1: end }); start = -1; gap = 0; }
      }
    }
  }
  const minLenV = Math.max(8, Math.round(h * (options.minLenPct ?? 4) / 100));
  const rawV: Array<{ x: number; y0: number; y1: number }> = [];
  for (let x = 0; x < w; x++) {
    let start = -1, gap = 0;
    for (let y = 0; y <= h; y++) {
      const d = y < h && darkV(x, y);
      if (d) { if (start < 0) start = y; gap = 0; }
      else if (start >= 0) {
        gap++;
        if (gap > maxGap || y === h) { const end = y - gap; if (end - start >= minLenV) rawV.push({ x, y0: start, y1: end }); start = -1; gap = 0; }
      }
    }
  }
  // Thick lines span several pixel rows; merge neighbours into one rule.
  const mergedH: HRule[] = [];
  let group: typeof rawH = [];
  const flushH = () => {
    if (!group.length) return;
    const y = group.reduce((a, g) => a + g.y, 0) / group.length;
    mergedH.push({ y: (y / h) * 100, x0: (Math.min(...group.map(g => g.x0)) / w) * 100, x1: (Math.max(...group.map(g => g.x1)) / w) * 100 });
    group = [];
  };
  for (const r of rawH) {
    const last = group[group.length - 1];
    if (last && (r.y - last.y > 2 || r.x1 < group[0].x0 || r.x0 > group[0].x1)) flushH();
    group.push(r);
  }
  flushH();
  const mergedV: VRule[] = [];
  let vg: typeof rawV = [];
  const flushV = () => {
    if (!vg.length) return;
    const x = vg.reduce((a, g) => a + g.x, 0) / vg.length;
    mergedV.push({ x: (x / w) * 100, y0: (Math.min(...vg.map(g => g.y0)) / h) * 100, y1: (Math.max(...vg.map(g => g.y1)) / h) * 100 });
    vg = [];
  };
  for (const r of rawV) {
    const last = vg[vg.length - 1];
    if (last && (r.x - last.x > 2 || r.y1 < vg[0].y0 || r.y0 > vg[0].y1)) flushV();
    vg.push(r);
  }
  flushV();
  return { h: joinCollinear(mergedH, 'h'), v: joinCollinear(mergedV, 'v') };
}

/** Joins pieces of one line broken by noise or a faint print ("—— ——" becomes "————"). */
function joinCollinear<T extends HRule | VRule>(rules: T[], dir: 'h' | 'v'): T[] {
  const pos = (r: any) => (dir === 'h' ? r.y : r.x);
  const a0 = (r: any) => (dir === 'h' ? r.x0 : r.y0);
  const a1 = (r: any) => (dir === 'h' ? r.x1 : r.y1);
  const sorted = [...rules].sort((p, q) => pos(p) - pos(q) || a0(p) - a0(q));
  const out: any[] = [];
  for (const r of sorted) {
    const prev = out.find(o => Math.abs(pos(o) - pos(r)) < 0.35 && a0(r) - a1(o) < 2.5 && a1(r) > a0(o));
    if (prev) {
      if (dir === 'h') { prev.x0 = Math.min(prev.x0, (r as any).x0); prev.x1 = Math.max(prev.x1, (r as any).x1); }
      else { prev.y0 = Math.min(prev.y0, (r as any).y0); prev.y1 = Math.max(prev.y1, (r as any).y1); }
    } else out.push({ ...r });
  }
  return out;
}

/**
 * Drops short "lines" that are really the bottoms of bold letters: a rule no
 * longer than the word it sits under, within that word's height.
 */
export function withoutTextStrokes(rules: PageRules, runs: LabelCandidate[]): PageRules {
  const h = rules.h.filter(r => !runs.some(run => {
    const height = run.heightPct || 1.2;
    return r.y >= run.y - height - 0.2 && r.y <= run.y + 0.45 && r.x0 >= run.x - 1.2 && r.x1 <= run.x + run.widthPct + 1.2;
  }));
  return h.length === rules.h.length ? rules : { h, v: rules.v };
}

export interface CellBox { left: number; right: number; top: number; bottom: number }

/** The ruled box around a point; falls back to the free space around it when there are no lines. */
export function cellAround(rules: PageRules, px: number, py: number, runs: LabelCandidate[] = []): CellBox {
  const tol = 0.6;
  const left = Math.max(0, ...rules.v.filter(r => r.x <= px + 0.3 && r.y0 - tol <= py && py <= r.y1 + tol).map(r => r.x));
  const rightRules = rules.v.filter(r => r.x > px + 0.3 && r.y0 - tol <= py && py <= r.y1 + tol).map(r => r.x);
  const topRules = rules.h.filter(r => r.y <= py - 0.2 && r.x0 - tol <= px && px <= r.x1 + tol).map(r => r.y);
  const bottomRules = rules.h.filter(r => r.y > py + 0.2 && r.x0 - tol <= px && px <= r.x1 + tol).map(r => r.y);
  const sameBand = runs.filter(r => Math.abs(r.y - py) < 0.8 && r.x > px + 1);
  const nextText = sameBand.length ? Math.min(...sameBand.map(r => r.x)) - 0.6 : 97;
  return {
    left,
    right: Math.min(rightRules.length ? Math.min(...rightRules) : 97, rightRules.length ? 100 : nextText),
    top: topRules.length ? Math.max(...topRules) : 0,
    bottom: bottomRules.length ? Math.min(...bottomRules) : 100,
  };
}

export interface CellFill {
  key: ProfileFieldKey | 'table';
  label: string;
  page: number;
  x: number;
  /** Baseline of the first line of text, percent from the top. */
  baseline: number;
  value: string;
  fontSize: number;
  /** The cell the value belongs to, so a second run does not add it again. */
  box: CellBox;
}

// ---- profile rows ---------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Reads "2021-03", "Mar 2021", "03/2021" or "2021" into a month and year. */
function parseMonthYear(raw: string | undefined): { m?: number; y: number } | null {
  const v = (raw || '').trim();
  if (!v) return null;
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^(\d{4})[-/](\d{1,2})/))) return { y: +m[1], m: +m[2] };
  if ((m = v.match(/^(\d{1,2})[-/](\d{4})$/))) return { y: +m[2], m: +m[1] };
  if ((m = v.match(/^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/))) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return { y: +m[2], m: i >= 0 ? i + 1 : undefined }; }
  if ((m = v.match(/^(\d{4})$/))) return { y: +m[1] };
  return null;
}

/** Formats a stored date for a column such as "From (mm/yy)", "Period (mm/yyyy)" or a plain date column. */
export function formatMonthYear(raw: string | undefined, hint: string): string {
  const d = parseMonthYear(raw);
  if (!d) return (raw || '').trim();
  const mm = d.m ? String(d.m).padStart(2, '0') : '';
  if (/mm\s*\/\s*yy(yy)?/i.test(hint)) {
    const yy = /yyyy/i.test(hint) ? String(d.y) : String(d.y).slice(-2);
    return mm ? `${mm}/${yy}` : yy;
  }
  return d.m ? `${MONTHS[d.m - 1][0].toUpperCase()}${MONTHS[d.m - 1].slice(1)} ${d.y}` : String(d.y);
}

type EduColumn = 'degree' | 'school' | 'country' | 'from' | 'to' | 'field' | 'result';
type RefColumn = 'name' | 'relationship' | 'company' | 'position' | 'phone' | 'email';
type JobColumn = 'company' | 'position' | 'period' | 'from' | 'to' | 'reason' | 'salary' | 'duties';

const EDU_COLUMNS: Array<[EduColumn, RegExp]> = [
  [ 'school', /\b(school|college|university|institution|institute|institusi|sekolah|universiti|kolej|nama institusi)\b/ ],
  [ 'degree', /\b(highest standard|qualification|degree|diploma|certificate obtained|standard|kelayakan|sijil|ijazah)\b/ ],
  [ 'country', /\bcountry\b/ ],
  [ 'field', /\b(field|major|course|subject|bidang|kursus)\b/ ],
  [ 'from', /^(date )?(from|start|commenced)\b|^(tahun )?(dari|mula)\b/ ],
  [ 'to', /^(date )?(to|end|completed|until)\b|^(tahun )?(hingga|sehingga|tamat)\b/ ],
];
const REF_COLUMNS: Array<[RefColumn, RegExp]> = [
  [ 'relationship', /\b(relation|relationship)\b/ ],
  [ 'phone', /\b(contact|phone|tel|telephone|mobile)\b/ ],
  [ 'email', /\b(e mail|email)\b/ ],
  [ 'company', /\b(company|employer|organi[sz]ation)\b/ ],
  [ 'position', /\b(position|designation|occupation|job title)\b/ ],
  [ 'name', /\bname\b/ ],
];
const JOB_COLUMNS: Array<[JobColumn, RegExp]> = [
  [ 'company', /\b(company|employer|organi[sz]ation|majikan|syarikat)\b/ ],
  [ 'position', /\b(position|designation|job title|title|role|jawatan)\b/ ],
  [ 'period', /\bperiod\b|\bduration\b|\bdates?\b of employment|\btempoh\b/ ],
  [ 'from', /^(date )?(from|start)\b|^(dari|mula)\b/ ],
  [ 'to', /^(date )?(to|end)\b|^(hingga|sehingga|tamat)\b/ ],
  [ 'reason', /\b(reason|sebab)\b/ ],
  [ 'salary', /\b(salary|pay|remuneration|gaji)\b/ ],
  [ 'duties', /\b(duties|responsibilit|job description|description|tugas|tanggungjawab)\b/ ],
];

function columnKind<T extends string>(text: string, table: Array<[T, RegExp]>): T | null {
  const t = normaliseLabel(text);
  for (const [kind, re] of table) if (re.test(t)) return kind;
  return null;
}

export interface TableData { education: Array<Partial<Record<EduColumn, string>>>; jobs: Array<Partial<Record<JobColumn, string>>>; referees: Array<Partial<Record<RefColumn, string>>>; skills: string; certificates: string }

/** Rows for education and work tables, plus the skills and certificate lists, taken from the profile. */
export function buildTableData(profile: Partial<UserProfile> | null | undefined, hint = ''): TableData {
  const edu = (profile?.education || []) as Education[];
  const exp = (profile?.experience || []) as Experience[];
  return {
    education: edu.map(e => ({
      degree: [e.degree, e.field].filter(Boolean).join(' in '), school: e.school, field: e.field,
      from: e.startDate, to: e.isCurrent ? 'Present' : e.endDate,
    })),
    jobs: exp.map(e => ({
      company: e.company, position: e.position, from: e.startDate, to: e.isCurrent ? 'Present' : e.endDate,
      period: [e.startDate, e.isCurrent ? 'Present' : e.endDate].filter(Boolean).join(' - '), duties: e.description,
    })),
    referees: (profile?.references || []).filter(r => r?.isVisible !== false).map(r => ({
      name: r.name, relationship: r.relationship, company: r.company, position: r.position, phone: r.phone, email: r.email,
    })),
    skills: (profile?.skills || []).join(', '),
    certificates: (profile?.certifications || []).map(c => [c.name, c.issuer].filter(Boolean).join(', ')).filter(Boolean).join('; '),
  };
}

function cellValue(kind: string, row: Record<string, string | undefined>, hint: string): string {
  if (kind === 'from' || kind === 'to') return formatMonthYear(row[kind], hint);
  if (kind === 'period') {
    const f = formatMonthYear(row.from, hint), t = row.to === 'Present' ? 'Present' : formatMonthYear(row.to, hint);
    return [f, t].filter(Boolean).join(' - ');
  }
  return (row[kind] || '').trim();
}

// ---- fitting text inside a cell -------------------------------------------

const AVG_CHAR = 0.5; // average glyph width as a share of font size (Helvetica)

/** Shrinks and wraps `text` so it stays inside widthPx x heightPx. Never goes below 8px. */
export function fitText(text: string, widthPx: number, heightPx: number, startSize = 13): { text: string; fontSize: number; lines: number } {
  const clean = text.replace(/\s+/g, ' ').trim();
  for (let size = startSize; size >= 8; size -= 1) {
    const perLine = Math.max(1, Math.floor(widthPx / (size * AVG_CHAR)));
    let lines = wrap(clean, perLine);
    const tooWide = lines.some(l => l.length > perLine); // one long word (an email) that cannot wrap
    if (size === 8 && tooWide) lines = wrap(clean, perLine).flatMap(l => l.match(new RegExp(`.{1,${perLine}}`, 'g')) || [l]);
    if ((!tooWide || size === 8) && (lines.length * size * 1.25 <= heightPx || size === 8)) {
      return { text: lines.join('\n'), fontSize: size, lines: lines.length };
    }
  }
  return { text: clean, fontSize: 8, lines: 1 };
}

function wrap(text: string, perLine: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= perLine) line += ' ' + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

// ---- the planner ------------------------------------------------------------

interface Cell { box: CellBox; runs: LabelCandidate[]; text: string; firstX: number; lastBaseline: number; lineH: number }

const LINE_H_DEFAULT = 1.7;
const boxKey = (b: CellBox) => [b.left, b.right, b.top, b.bottom].map(n => Math.round(n * 2)).join('|');

function buildCells(runs: LabelCandidate[], rules: PageRules): Cell[] {
  const cells = new Map<string, Cell>();
  for (const run of runs) {
    if (!run.text.trim()) continue;
    const box = cellAround(rules, run.x + 0.3, run.y - 0.6, runs);
    const k = boxKey(box);
    let cell = cells.get(k);
    if (!cell) { cell = { box, runs: [], text: '', firstX: run.x, lastBaseline: 0, lineH: LINE_H_DEFAULT }; cells.set(k, cell); }
    cell.runs.push(run);
  }
  for (const cell of cells.values()) {
    cell.runs.sort((a, b) => Math.abs(a.y - b.y) < 0.5 ? a.x - b.x : a.y - b.y);
    cell.text = cell.runs.map(r => r.text.trim()).join(' ').replace(/\s+/g, ' ').trim();
    cell.firstX = Math.min(...cell.runs.map(r => r.x));
    cell.lastBaseline = Math.max(...cell.runs.map(r => r.y));
    const hs = cell.runs.map(r => r.heightPct).filter((h): h is number => !!h);
    cell.lineH = hs.length ? Math.max(1.2, Math.max(...hs) * 1.15) : LINE_H_DEFAULT;
  }
  return [...cells.values()];
}

/** The part of a cell's text that names what is asked for, e.g. "Full Name in BLOCK LETTERS" from a long caption. */
function captionOf(cell: Cell): string {
  const first = cell.runs[0]?.text.trim() || cell.text;
  const firstLine = cell.runs.filter(r => Math.abs(r.y - cell.runs[0].y) < 0.6).map(r => r.text.trim()).join(' ');
  return (firstLine || first).replace(/^\d+\s*[.)]\s*/, '').trim();
}

const FOREIGN = /\b(foreign|overseas|permanent|previous|former|spouse|parent|guardian|emergency|referee|next of kin|employer|company)\b/;

function singleKey(caption: string): ProfileFieldKey | null {
  const cut = caption.split(/\s*[:(]/)[0].trim() || caption;
  const t = normaliseLabel(cut);
  if (!t || t.length > 60 || FOREIGN.test(normaliseLabel(caption).split(/\s+/).slice(0, 4).join(' '))) return null;
  return matchProfileField(cut);
}

/**
 * Places answers inside table cells. `occupied` lists values the label
 * matcher already placed, so they are not repeated.
 */
export function planCellFills(
  runs: LabelCandidate[],
  rulesByPage: Record<number, PageRules>,
  values: ProfileFieldValues,
  data: TableData,
  pageSizes: Record<number, { width: number; height: number }>,
  occupied: Array<{ page: number; key: string; x: number; y: number }> = [],
): CellFill[] & { headerBoxes: Array<{ page: number; box: CellBox }> } {
  const fills = [] as unknown as CellFill[] & { headerBoxes: Array<{ page: number; box: CellBox }> };
  fills.headerBoxes = [];
  const pages = [...new Set(runs.map(r => r.page))];
  for (const page of pages) {
    const pageRuns = runs.filter(r => r.page === page);
    const rules = withoutTextStrokes(rulesByPage[page] || { h: [], v: [] }, pageRuns);
    const size = pageSizes[page] || { width: 800, height: 1100 };
    const cells = buildCells(pageRuns, rules);
    const used = new Set<string>();
    const placeBelow = (cell: Cell, label: string, key: CellFill['key'], value: string, startSize = 13, rowBox?: CellBox) => {
      if (!value) return false;
      const box = rowBox || cell.box;
      const x = (rowBox ? box.left : Math.min(cell.firstX, box.left + 40)) + 0.7;
      const top = rowBox ? box.top + 0.4 : cell.lastBaseline + 0.5;
      const heightPct = box.bottom - top - 0.5;
      if (heightPct < 1.2) return false;
      const widthPx = ((box.right - x - 0.7) / 100) * size.width;
      const heightPx = (heightPct / 100) * size.height;
      const fit = fitText(value, widthPx, heightPx, startSize);
      const lineHpct = ((fit.fontSize * 1.25) / size.height) * 100;
      const baseline = Math.min(top + lineHpct * 0.92 + (rowBox ? 0.6 : 0), box.bottom - 0.4);
      fills.push({ key, label, page, x, baseline, value: fit.text, fontSize: fit.fontSize, box });
      return true;
    };

    // 1. Tables: a row of column titles with empty cells beneath.
    const bandOf = new Map<string, Cell[]>();
    for (const c of cells) { const k = `${Math.round(c.box.top * 2)}|${Math.round(c.box.bottom * 2)}`; bandOf.set(k, [...(bandOf.get(k) || []), c]); }
    const tableHeaders = new Set<Cell>();
    for (const band of bandOf.values()) {
      if (band.length < 2) continue;
      const edu = band.map(c => ({ c, k: columnKind(c.text, EDU_COLUMNS) }));
      const job = band.map(c => ({ c, k: columnKind(c.text, JOB_COLUMNS) }));
      const eduHits = edu.filter(e => e.k).length, jobHits = job.filter(e => e.k).length;
      // Column titles fill their cell; a label with room left under it holds its own answer instead.
      const snug = band.filter(c => c.box.bottom - c.lastBaseline < c.lineH * 1.4).length >= band.length * 0.6;
      if (!snug) continue;
      const ref = band.map(c => ({ c, k: columnKind(c.text, REF_COLUMNS) }));
      const refHits = ref.filter(e => e.k).length;
      const isEdu = eduHits >= 3 && eduHits >= jobHits;
      const isJob = !isEdu && jobHits >= 3;
      const isRef = !isEdu && !isJob && refHits >= 2 && ref.some(e => e.k === 'name');
      if (!isEdu && !isJob && !isRef) continue;
      const cols = (isEdu ? edu : isJob ? job : ref).filter(e => e.k) as Array<{ c: Cell; k: string }>;
      const rows = isEdu ? data.education : isJob ? data.jobs : data.referees;
      for (const col of cols) { tableHeaders.add(col.c); fills.headerBoxes.push({ page, box: col.c.box }); }
      // Walk down the empty cells under the header.
      let y = cols[0].c.box.bottom + 0.5;
      for (let r = 0; r < rows.length; r++) {
        const probe = cellAround(rules, cols[0].c.box.left + 0.8, y + 0.8, pageRuns);
        const rowHasText = pageRuns.some(p => p.x >= probe.left && p.x < probe.right && p.y > probe.top && p.y <= probe.bottom);
        if (rowHasText || probe.bottom - probe.top < 1.5) break;
        for (const col of cols) {
          const colBox = cellAround(rules, col.c.box.left + 0.8, y + 0.8, pageRuns);
          const value = cellValue(col.k, rows[r] as Record<string, string | undefined>, col.c.text);
          if (!value) continue;
          // Value sits in the middle of its row, inside its own column.
          const box: CellBox = { left: colBox.left, right: colBox.right, top: colBox.top, bottom: colBox.bottom };
          placeBelow(col.c, isEdu ? 'Education' : isJob ? 'Work history' : 'Referees', 'table', value, 12, box);
        }
        y = probe.bottom + 0.5;
      }
    }

    // 2. Numbered work blocks: "1. Company's Name", "Position Held", "Period of Employment".
    const seen: Record<string, number> = {};
    for (const cell of cells) {
      if (tableHeaders.has(cell)) continue;
      const caption = captionOf(cell);
      const jobKind = columnKind(caption.split(/\s*[:(]/)[0], JOB_COLUMNS);
      if (!jobKind || jobKind === 'from' || jobKind === 'to' || jobKind === 'duties' || jobKind === 'salary' || jobKind === 'reason') continue;
      if (!/\b(name|position|period|held|employer|duration|designation|title)\b/i.test(caption)) continue;
      if (cell.runs.some(r => /:\s*$/.test(r.text) || /_{3,}/.test(r.text))) continue;
      const n = seen[jobKind] = (seen[jobKind] ?? -1) + 1;
      const numbered = caption.match(/^(\d+)/) || cell.text.match(/^(\d+)\s*[.)]/);
      const row = data.jobs[numbered ? Math.max(0, +numbered[1] - 1) : n];
      if (!row) continue;
      const value = cellValue(jobKind, row as Record<string, string | undefined>, cell.text);
      if (value) { placeBelow(cell, jobKind, 'table', value, 13); used.add(boxKey(cell.box)); }
    }

    // 3. Single label cells with room under the label: "Email Address", "Full Name in BLOCK LETTERS"...
    for (const cell of cells) {
      if (tableHeaders.has(cell) || used.has(boxKey(cell.box))) continue;
      if (cell.runs.some((r, i) => i > 0 && (/:\s*$/.test(r.text) || /_{3,}/.test(r.text)))) continue; // a container of inline labels
      if (/\b(certificates?|systems knowledge|other relevant)\b/.test(normaliseLabel(cell.text))) continue; // handled as the skills box below
      const caption = captionOf(cell);
      if (/[:：]\s*$/.test(caption)) continue; // "Address :" style labels take their answer beside them
      const key = singleKey(caption);
      if (!key) continue;
      const value = valueForLabel(key, caption, values);
      if (!value || key === 'signature') continue;
      const first = cell.runs[0];
      if (occupied.some(o => o.page === page && o.key === key && o.x >= cell.box.left - 0.5 && o.x <= cell.box.right && o.y >= cell.box.top && o.y <= cell.box.bottom + 0.5)) continue;
      // Empty space must exist under the label inside this cell.
      if (cell.box.bottom - cell.lastBaseline < cell.lineH * 0.9) continue;
      if (placeBelow(cell, caption, key, value, 13)) used.add(boxKey(cell.box));
      void first;
    }

    // 4. A big open box asking for skills or certificates.
    for (const cell of cells) {
      if (tableHeaders.has(cell) || used.has(boxKey(cell.box))) continue;
      const t = normaliseLabel(cell.text);
      if (!/\b(certificates?|skills|systems knowledge|other relevant)\b/.test(t)) continue;
      if (cell.box.bottom - cell.lastBaseline < cell.lineH * 1.6) continue;
      const parts = [data.skills && `Skills: ${data.skills}`, data.certificates && `Certificates: ${data.certificates}`].filter(Boolean).join('. ');
      if (placeBelow(cell, 'Skills and certificates', 'table', parts, 12)) used.add(boxKey(cell.box));
    }
  }
  return fills;
}

/** Reads the ruled lines of a rendered page canvas (browser only). */
export function rulesFromCanvas(canvas: HTMLCanvasElement): PageRules {
  try {
    const scale = Math.min(1, 1000 / canvas.width);
    const w = Math.max(1, Math.round(canvas.width * scale)), h = Math.max(1, Math.round(canvas.height * scale));
    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    const ctx = small.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D | null;
    if (!ctx) return { h: [], v: [] };
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
    return detectRules(ctx.getImageData(0, 0, w, h));
  } catch {
    return { h: [], v: [] };
  }
}

const inBox = (b: CellBox, x: number, y: number) => x >= b.left - 0.5 && x <= b.right + 0.5 && y > b.top - 0.5 && y <= b.bottom + 0.5;

/**
 * Takes answers placed beside printed labels and keeps them inside their
 * cell: an answer that would run past the cell edge is shrunk, wrapped, or
 * moved under its label. Answers that fall in a table header or in a cell the
 * table planner already filled are dropped.
 */
export function fitLabelFills(
  planned: Array<{ key: ProfileFieldKey; label: string; page: number; x: number; baseline: number; value: string }>,
  runs: LabelCandidate[],
  rulesByPage: Record<number, PageRules>,
  pageSizes: Record<number, { width: number; height: number }>,
  cellFills: Array<{ page: number; box: CellBox }> & { headerBoxes?: Array<{ page: number; box: CellBox }> },
): CellFill[] {
  const out: CellFill[] = [];
  for (const f of planned) {
    const blocked = [...(cellFills.headerBoxes || []), ...cellFills];
    if (blocked.some(b => b.page === f.page && inBox(b.box, f.x - 1, f.baseline))) continue;
    if (f.key === 'signature') continue;
    const rules = withoutTextStrokes(rulesByPage[f.page] || { h: [], v: [] }, runs.filter(r => r.page === f.page));
    const size = pageSizes[f.page] || { width: 800, height: 1100 };
    const pageRuns = runs.filter(r => r.page === f.page);
    const box = cellAround(rules, Math.max(0, f.x - 1.5), f.baseline - 0.6, pageRuns);
    const availPct = box.right - f.x - 0.7;
    const availPx = (availPct / 100) * size.width;
    const oneLine = fitText(f.value, availPx, 16, 13);
    if (availPx > 0 && oneLine.lines === 1 && oneLine.fontSize >= 10) {
      out.push({ key: f.key, label: f.label, page: f.page, x: f.x, baseline: f.baseline, value: oneLine.text, fontSize: oneLine.fontSize, box });
      continue;
    }
    // Not enough room beside the label: put it under the label, across the cell.
    const lineH = 1.9;
    const x = box.left + 0.7;
    const top = f.baseline + 0.5;
    const room = box.bottom - top - 0.4;
    if (room >= 1.4) {
      const fit = fitText(f.value, ((box.right - x - 0.7) / 100) * size.width, (room / 100) * size.height, 13);
      out.push({ key: f.key, label: f.label, page: f.page, x, baseline: Math.min(top + lineH * 0.9, box.bottom - 0.4), value: fit.text, fontSize: fit.fontSize, box });
    } else {
      const fit = fitText(f.value, Math.max(40, availPx), 16, 13);
      out.push({ key: f.key, label: f.label, page: f.page, x: f.x, baseline: f.baseline, value: fit.text, fontSize: fit.fontSize, box });
    }
  }
  return out;
}

/** Which column of an education or work history table a title names ("Institution", "Jawatan"...). */
export function tableColumnKind(title: string, table: 'education' | 'jobs'): string | null {
  return table === 'education' ? columnKind(title, EDU_COLUMNS) : columnKind(title, JOB_COLUMNS);
}

/** The value for one cell of a history table row, formatted for its column title. */
export function tableCellValue(kind: string, row: Record<string, string | undefined>, title: string): string {
  return cellValue(kind, row, title);
}
