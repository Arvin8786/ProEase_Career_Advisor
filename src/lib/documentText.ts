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

/**
 * Reads text from a File. Returns '' for scans and other files with no text
 * layer, so the caller can fall back to the AI reader.
 */
export async function extractFileText(file: File | Blob, fileName = (file as File).name || ''): Promise<string> {
  const name = fileName.toLowerCase();
  const type = file.type || '';
  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    const { pdfjsLib } = await import('./pdfWorker');
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    try {
      return await extractPdfText(pdf);
    } finally {
      pdf.destroy?.();
    }
  }
  if (name.endsWith('.docx')) {
    const mammoth = (await import('mammoth')).default;
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return (result.value || '').trim();
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer());
    return wb.SheetNames.map(n => XLSX.utils.sheet_to_txt(wb.Sheets[n])).join('\n\n').trim();
  }
  if (type.startsWith('text/') || name.endsWith('.txt') || name.endsWith('.md')) {
    return (await file.text()).trim();
  }
  return '';
}
