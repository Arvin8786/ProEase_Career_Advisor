/**
 * Reads the text out of uploaded documents so they can be recognised and
 * used to fill the profile. PDFs are read with pdf.js, Word files with
 * mammoth, spreadsheets with xlsx and plain text as is. Scanned images have
 * no text layer and need the AI reader instead.
 */

export interface PositionedText {
  str: string;
  /** PDF user-space position of the start of the run. */
  x: number;
  y: number;
  width?: number;
}

/** Joins pdf.js text runs into reading-order lines (top to bottom, left to right). */
export function groupTextIntoLines(items: PositionedText[], tolerance = 3): string[] {
  const runs = items
    .filter(i => i && typeof i.str === 'string' && i.str.trim())
    .map(i => ({ ...i, x: Number(i.x) || 0, y: Number(i.y) || 0 }))
    .sort((a, b) => (Math.abs(b.y - a.y) > tolerance ? b.y - a.y : a.x - b.x));

  const lines: Array<{ y: number; parts: typeof runs }> = [];
  for (const run of runs) {
    const line = lines.find(l => Math.abs(l.y - run.y) <= tolerance);
    if (line) line.parts.push(run);
    else lines.push({ y: run.y, parts: [run] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map(l => {
      const parts = l.parts.sort((a, b) => a.x - b.x);
      let text = '';
      let lastEnd: number | null = null;
      for (const p of parts) {
        const gap = lastEnd === null ? 0 : p.x - lastEnd;
        if (text && !text.endsWith(' ') && !p.str.startsWith(' ') && gap > 1) text += ' ';
        text += p.str;
        lastEnd = p.x + (p.width || p.str.length * 5);
      }
      return text.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

/** Reads all the text from a pdf.js document (up to maxPages pages). */
export async function extractPdfText(pdfDoc: any, maxPages = 15): Promise<string> {
  const pages = Math.min(pdfDoc?.numPages || 0, maxPages);
  const out: string[] = [];
  for (let p = 1; p <= pages; p++) {
    try {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      const items: PositionedText[] = (content.items as any[]).map(it => ({
        str: it.str || '',
        x: it.transform?.[4] ?? 0,
        y: it.transform?.[5] ?? 0,
        width: it.width,
      }));
      out.push(groupTextIntoLines(items).join('\n'));
    } catch {
      // Skip a page that can't be read rather than losing the whole document.
    }
  }
  return out.filter(Boolean).join('\n\n').trim();
}

export type FileKind = 'pdf' | 'docx' | 'xlsx' | 'xls' | 'csv' | 'rtf' | 'text' | 'image' | 'doc' | 'unknown';

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

/**
 * Works out what a file really is from its first bytes, then its type and
 * name, so a Word file named ".pdf" or a file with no extension still opens.
 */
export function detectFileKind(head: Uint8Array, name = '', mime = ''): FileKind {
  const n = name.toLowerCase();
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47]) || startsWith(head, [0xff, 0xd8, 0xff]) || startsWith(head, [0x47, 0x49, 0x46]) || (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && head[8] === 0x57)) return 'image';
  if (startsWith(head, [0x7b, 0x5c, 0x72, 0x74, 0x66])) return 'rtf';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    // Word and Excel files are both zip files; the extension or type says which.
    if (n.endsWith('.xlsx') || /spreadsheetml/.test(mime)) return 'xlsx';
    if (n.endsWith('.docx') || /wordprocessingml/.test(mime)) return 'docx';
    return n.endsWith('.xlsm') ? 'xlsx' : 'docx';
  }
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0])) return /\.xls$/.test(n) || /ms-excel/.test(mime) ? 'xls' : 'doc';
  if (mime === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (n.endsWith('.csv') || mime === 'text/csv') return 'csv';
  if (mime.startsWith('text/') || /\.(txt|md|text)$/.test(n)) return 'text';
  if (/\.(xlsx|xls)$/.test(n)) return n.endsWith('.xls') ? 'xls' : 'xlsx';
  if (n.endsWith('.docx')) return 'docx';
  if (n.endsWith('.doc')) return 'doc';
  if (n.endsWith('.rtf')) return 'rtf';
  return 'unknown';
}

/** Plain text from rich text (RTF) without any formatting codes. */
export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(par|line)\b ?/g, '\n')
    .replace(/\\tab\b ?/g, '\t')
    .replace(/\{\\\*[^{}]*\}/g, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** Why a file could not be read, in words a person can act on. */
export function unreadableReason(kind: FileKind): string {
  if (kind === 'doc') return 'Old .doc files cannot be read. Save it as .docx or PDF and upload that.';
  if (kind === 'image') return "Pictures can't be read here, so please fill in the details yourself.";
  if (kind === 'unknown') return "I don't recognise this file type. PDF, Word (.docx), Excel (.xlsx, .xls, .csv), RTF and text files work.";
  return 'This file has no readable text (it may be a scan).';
}

/**
 * Reads text from a File. Returns '' for scans and other files with no text
 * layer, so the caller can fall back to the AI reader.
 */
export async function extractFileText(file: File | Blob, fileName = (file as File).name || ''): Promise<string> {
  const buf = await file.arrayBuffer();
  const kind = detectFileKind(new Uint8Array(buf.slice(0, 16)), fileName, file.type || '');
  if (kind === 'pdf') {
    const { pdfjsLib } = await import('./pdfWorker');
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    try {
      return await extractPdfText(pdf);
    } finally {
      pdf.destroy?.();
    }
  }
  if (kind === 'docx') {
    const mammoth = (await import('mammoth')).default;
    const result = await mammoth.extractRawText({ arrayBuffer: buf });
    return (result.value || '').trim();
  }
  if (kind === 'xlsx' || kind === 'xls' || kind === 'csv') {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf);
    return wb.SheetNames.map(n => XLSX.utils.sheet_to_csv(wb.Sheets[n], { FS: '\t', blankrows: false })).join('\n\n').trim();
  }
  if (kind === 'rtf') return rtfToText(new TextDecoder().decode(buf));
  if (kind === 'text') return new TextDecoder().decode(buf).trim();
  return '';
}
