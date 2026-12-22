/**
 * Fills a Word (.docx) application form in place, keeping its layout and
 * formatting. It finds:
 *  - paragraph labels with a blank ("Full Name: ________", two on one line too),
 *  - table rows with a label cell and an empty cell beside it,
 *  - education and work history tables (a row of column titles with empty rows below).
 * Sections about someone else (emergency contact, referees, spouse) are left alone.
 * Nothing is invented: only profile values are written, and text already in
 * the form is never replaced.
 */
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {
  ANSWER_KEYS,
  OTHER_PERSON,
  matchProfileField,
  normaliseLabel,
  valueForLabel,
  type ProfileFieldKey,
  type ProfileFieldValues,
} from './formFieldMatching';
import { tableColumnKind, tableCellValue, type TableData } from './cellFill';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export interface DocxFill { key: ProfileFieldKey | 'table'; label: string; value: string }
export interface DocxGap { key: ProfileFieldKey; label: string }
export interface DocxFillResult { bytes: Uint8Array; fills: DocxFill[]; gaps: DocxGap[] }

const ANSWER_SET = new Set<ProfileFieldKey>(ANSWER_KEYS);
const BLANK = /^[\s_.…\-–]*$/;

const kids = (el: any, name: string): any[] => {
  const out: any[] = [];
  for (let n = el?.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === name) out.push(n);
  return out;
};
const all = (el: any, name: string): any[] => Array.from(el.getElementsByTagNameNS(W, name) as ArrayLike<any>);
const textNodes = (el: any): any[] => all(el, 't');
const textOf = (el: any) => textNodes(el).map(t => t.textContent || '').join('');

function isHeadingParagraph(p: any, text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 60 || /[:_]/.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  const bold = all(p, 'b').length > 0 || /Heading/i.test(all(p, 'pStyle')[0]?.getAttributeNS(W, 'val') || '');
  return (letters.length >= 4 && letters === letters.toUpperCase()) || bold || (t.split(/\s+/).length <= 4 && !matchProfileField(t));
}

/** Puts `value` in place of the characters [start, end) of a paragraph's text, keeping the runs' formatting. */
function replaceRange(nodes: any[], start: number, end: number, value: string) {
  let pos = 0;
  let written = false;
  for (const node of nodes) {
    const text: string = node.textContent || '';
    const a = pos, b = pos + text.length;
    pos = b;
    if (b <= start || a >= end) {
      if (a >= end && !written) { /* nothing */ }
      continue;
    }
    const from = Math.max(0, start - a), to = Math.min(text.length, end - a);
    const next = text.slice(0, from) + (written ? '' : value) + text.slice(to);
    written = true;
    node.textContent = next;
    node.setAttribute('xml:space', 'preserve');
  }
  if (!written && nodes.length) {
    // The blank is past the last character (a label at the end of the line).
    const last = nodes[nodes.length - 1];
    last.textContent = (last.textContent || '') + value;
    last.setAttribute('xml:space', 'preserve');
  }
}

/** Adds text to an empty table cell, in a new run of its first paragraph. */
function writeCell(doc: any, tc: any, value: string) {
  let p = kids(tc, 'p')[0];
  if (!p) { p = doc.createElementNS(W, 'w:p'); tc.appendChild(p); }
  const r = doc.createElementNS(W, 'w:r');
  const lines = value.split('\n');
  lines.forEach((line, i) => {
    if (i > 0) r.appendChild(doc.createElementNS(W, 'w:br'));
    const t = doc.createElementNS(W, 'w:t');
    t.setAttribute('xml:space', 'preserve');
    t.appendChild(doc.createTextNode(line));
    r.appendChild(t);
  });
  p.appendChild(r);
}

/** "Label: ____" pieces in a paragraph, with where each blank starts and ends. */
function paragraphBlanks(text: string): Array<{ label: string; start: number; end: number; hasBlank: boolean }> {
  const out: Array<{ label: string; start: number; end: number; hasBlank: boolean }> = [];
  const re = /([A-Za-z][A-Za-z0-9 .,'’/()&-]{0,60}?)\s*[:：]\s*([_.…]{2,}|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const label = m[1].replace(/^.*[_.…]{2,}\s*/, '').trim();
    const blank = m[2] || '';
    if (!label) continue;
    const colonEnd = m.index + m[0].length - blank.length;
    // Keep one space after the colon.
    const start = blank ? m.index + m[0].length - blank.length : colonEnd;
    const needsSpace = !/\s$/.test(text.slice(0, start));
    out.push({ label, start, end: start + blank.length, hasBlank: !!blank || m.index + m[0].length === text.length });
    if (needsSpace) (out[out.length - 1] as any).space = true;
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out.filter(o => o.hasBlank);
}

export async function fillDocx(bytes: Uint8Array, values: ProfileFieldValues, data: TableData): Promise<DocxFillResult> {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('This Word file has no document body.');
  const xml = await file.async('string');
  const doc: any = new DOMParser().parseFromString(xml, 'text/xml');
  const body = all(doc, 'body')[0];
  const fills: DocxFill[] = [];
  const gaps: DocxGap[] = [];
  const used = new Set<ProfileFieldKey>();
  let otherPerson = false;

  const take = (key: ProfileFieldKey, label: string): string | null => {
    if (key === 'signature') return null;
    const value = valueForLabel(key, label, values);
    if (!value) {
      if (ANSWER_SET.has(key) && !gaps.some(g => g.key === key)) gaps.push({ key, label });
      return null;
    }
    return value;
  };

  for (const block of Array.from(body.childNodes as ArrayLike<any>)) {
    if (block.nodeType !== 1) continue;
    if (block.localName === 'p') {
      const text = textOf(block);
      if (!text.trim()) continue;
      if (isHeadingParagraph(block, text)) {
        otherPerson = OTHER_PERSON.test(normaliseLabel(text));
        continue;
      }
      const nodes = textNodes(block);
      // Work from the end so earlier positions stay valid.
      for (const piece of paragraphBlanks(text).reverse()) {
        const key = matchProfileField(piece.label);
        if (!key) continue;
        // Under a heading about someone else only the signing date is ours.
        if (otherPerson && key !== 'date') continue;
        const value = take(key, piece.label);
        if (!value) continue;
        replaceRange(nodes, piece.start, piece.end, `${(piece as any).space ? ' ' : ''}${value}`);
        fills.push({ key, label: piece.label, value });
        used.add(key);
      }
      continue;
    }
    if (block.localName !== 'tbl') continue;
    const rows = kids(block, 'tr').map(tr => kids(tr, 'tc'));
    const texts = rows.map(r => r.map(tc => textOf(tc).trim()));
    // A table that starts with a heading row ("Emergency Contact") is about someone else.
    const firstNonEmpty = texts.find(r => r.some(Boolean)) || [];
    const tableOther = otherPerson || (firstNonEmpty.filter(Boolean).length === 1 && OTHER_PERSON.test(normaliseLabel(firstNonEmpty.filter(Boolean)[0])));
    if (tableOther) continue;

    // History tables: a row of column titles, then empty rows.
    let handled = false;
    for (let r = 0; r < rows.length && !handled; r++) {
      const edu = texts[r].map(t => tableColumnKind(t, 'education'));
      const job = texts[r].map(t => tableColumnKind(t, 'jobs'));
      const eduHits = edu.filter(Boolean).length, jobHits = job.filter(Boolean).length;
      const isEdu = eduHits >= 2 && edu.some(k => k === 'school' || k === 'degree') && eduHits >= jobHits;
      const isJob = !isEdu && jobHits >= 2 && job.some(k => k === 'company' || k === 'position');
      if (!isEdu && !isJob) continue;
      const kinds = isEdu ? edu : job;
      const source = isEdu ? data.education : data.jobs;
      let n = 0;
      for (let rr = r + 1; rr < rows.length && n < source.length; rr++) {
        if (texts[rr].some(t => t && !BLANK.test(t))) break;
        kinds.forEach((kind, c) => {
          if (!kind || !rows[rr][c]) return;
          const value = tableCellValue(kind, source[n] as Record<string, string | undefined>, texts[r][c]);
          if (!value) return;
          writeCell(doc, rows[rr][c], value);
          fills.push({ key: 'table', label: texts[r][c], value });
        });
        n++;
      }
      handled = true;
    }
    if (handled) continue;

    // Label cells with an empty cell beside them.
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const label = texts[r][c].replace(/[:：]\s*$/, '').trim();
        if (!label || label.split(/\s+/).length > 7) continue;
        const key = matchProfileField(label);
        if (!key) continue;
        // "Name: ____" inside one cell.
        const inline = paragraphBlanks(texts[r][c]);
        if (inline.length && /[_.…]{2,}/.test(texts[r][c])) {
          const value = take(key, inline[0].label);
          if (!value) continue;
          const nodes = textNodes(rows[r][c]);
          replaceRange(nodes, inline[0].start, inline[0].end, `${(inline[0] as any).space ? ' ' : ''}${value}`);
          fills.push({ key, label: inline[0].label, value });
          continue;
        }
        const target = rows[r][c + 1];
        if (!target || !BLANK.test(texts[r][c + 1] || '')) continue;
        const value = take(key, label);
        if (!value) continue;
        writeCell(doc, target, value);
        texts[r][c + 1] = value;
        fills.push({ key, label, value });
        used.add(key);
      }
    }
  }

  zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
  const out = await zip.generateAsync({ type: 'uint8array' });
  return { bytes: out, fills, gaps };
}

/** True for Word uploads, which open in the Word view. */
export function isWordDoc(doc: { fileName?: string; fileType?: string } | null | undefined): boolean {
  if (!doc) return false;
  return /\.docx$/i.test(doc.fileName || '') || /wordprocessingml/i.test(doc.fileType || '');
}
