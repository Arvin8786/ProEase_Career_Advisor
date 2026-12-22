/**
 * On-device text reading for scans and photos, so printed labels can be
 * found without the AI service. Tesseract gives words with boxes; these are
 * grouped into the same "text runs" (label text with a position in percent
 * of the page) that pdf.js gives for digital PDFs, so the same label and
 * table planners can fill them.
 */
import type { LabelCandidate } from './formFieldMatching';
import { detectRules, type PageRules } from './cellFill';

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** Where the letters sit, when the reader gives it. */
  baselineY?: number;
}

/**
 * Groups OCR words into label-sized runs. Words on one line stay together
 * unless there is a wide gap between them, or the first ends with a colon
 * ("IC No.:   Date of Birth:" becomes two runs).
 */
export function wordsToRuns(words: OcrWord[], width: number, height: number, page = 1): LabelCandidate[] {
  const clean = words
    .map(w => ({ ...w, text: (w.text || '').trim() }))
    .filter(w => w.text && w.confidence >= 30 && w.bbox.x1 > w.bbox.x0 && w.bbox.y1 > w.bbox.y0)
    // Lines of underscores or dots are blanks to write on, not words.
    .filter(w => !/^[_.…\-–—|]+$/.test(w.text));
  if (!clean.length) return [];
  const heights = clean.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 10;

  // Lines: words whose vertical middles are close.
  const sorted = [...clean].sort((a, b) => (a.bbox.y0 + a.bbox.y1) / 2 - (b.bbox.y0 + b.bbox.y1) / 2);
  const lines: OcrWord[][] = [];
  for (const w of sorted) {
    const mid = (w.bbox.y0 + w.bbox.y1) / 2;
    const line = lines.find(l => Math.abs(l.reduce((a, x) => a + (x.bbox.y0 + x.bbox.y1) / 2, 0) / l.length - mid) < medianH * 0.6);
    if (line) line.push(w); else lines.push([w]);
  }

  const runs: LabelCandidate[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    let group: OcrWord[] = [];
    const flush = () => {
      if (!group.length) return;
      const x0 = Math.min(...group.map(g => g.bbox.x0));
      const x1 = Math.max(...group.map(g => g.bbox.x1));
      // Baseline: where the letters sit (descenders and stray marks pull the box lower).
      const bottoms = group.map(g => g.baselineY ?? g.bbox.y1).sort((a, b) => a - b);
      const baseline = bottoms[Math.floor((bottoms.length - 1) / 2)];
      const h = Math.max(...group.map(g => g.bbox.y1 - g.bbox.y0));
      runs.push({
        page,
        text: group.map(g => g.text).join(' '),
        x: Number(((x0 / width) * 100).toFixed(1)),
        y: Number(((baseline / height) * 100).toFixed(1)),
        widthPct: Number((((x1 - x0) / width) * 100).toFixed(1)),
        heightPct: Number(((h / height) * 100).toFixed(2)),
      });
      group = [];
    };
    for (const w of line) {
      const prev = group[group.length - 1];
      if (prev) {
        const gap = w.bbox.x0 - prev.bbox.x1;
        if (gap > medianH * 1.6 || /[:：]$/.test(prev.text)) flush();
      }
      group.push(w);
    }
    flush();
  }
  return runs.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Paints table lines white so the text reader sees only the words inside the cells. */
export function eraseRules(ctx: { fillStyle: any; fillRect: (x: number, y: number, w: number, h: number) => void }, rules: PageRules, width: number, height: number) {
  ctx.fillStyle = '#ffffff';
  const t = Math.max(2, Math.round(Math.min(width, height) / 400));
  // Only long lines: short ones may be the bottoms of bold words, which must stay readable.
  for (const r of rules.h.filter(r => r.x1 - r.x0 >= 12)) ctx.fillRect((r.x0 / 100) * width - t, (r.y / 100) * height - t, ((r.x1 - r.x0) / 100) * width + 2 * t, 2 * t + 1);
  for (const r of rules.v.filter(r => r.y1 - r.y0 >= 2)) ctx.fillRect((r.x / 100) * width - t, (r.y0 / 100) * height - t, 2 * t + 1, ((r.y1 - r.y0) / 100) * height + 2 * t);
}

/** Tesseract's output, flattened to words. */
export function wordsFromTesseract(data: any): OcrWord[] {
  const out: OcrWord[] = [];
  for (const block of data?.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const b = word => word?.baseline?.has_baseline !== false && word?.baseline ? (word.baseline.y0 + word.baseline.y1) / 2 : undefined;
        for (const word of line.words || []) {
          const base = b(word) ?? b(line);
          // Only trust a baseline that falls inside the word's own box.
          const ok = base !== undefined && base >= word.bbox.y0 && base <= word.bbox.y1 + 1;
          out.push({ text: word.text, confidence: word.confidence, bbox: word.bbox, baselineY: ok ? base : undefined });
        }
      }
    }
  }
  return out;
}

/**
 * How far a photographed page is turned, in degrees (positive is clockwise).
 * Tries small angles and keeps the one where the dark pixels line up into
 * the sharpest rows of text and lines.
 */
export function estimateSkew(img: { data: ArrayLike<number>; width: number; height: number }, maxDeg = 4): number {
  const { data, width: w, height: h } = img;
  const step = Math.max(1, Math.round(w / 500));
  const pts: Array<[number, number]> = [];
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 110) pts.push([x - w / 2, y - h / 2]);
    }
  }
  if (pts.length < 50) return 0;
  const score = (deg: number) => {
    const a = (deg * Math.PI) / 180, sin = Math.sin(a), cos = Math.cos(a);
    const bins = new Map<number, number>();
    for (const [x, y] of pts) {
      const r = Math.round((y * cos - x * sin) / step);
      bins.set(r, (bins.get(r) || 0) + 1);
    }
    let sum = 0;
    for (const c of bins.values()) sum += c * c;
    return sum;
  };
  let best = 0, bestScore = score(0);
  for (let d = -maxDeg; d <= maxDeg + 1e-9; d += 0.25) {
    const s = score(d);
    if (s > bestScore) { best = d; bestScore = s; }
  }
  // Refine around the best coarse angle.
  for (let d = best - 0.2; d <= best + 0.2 + 1e-9; d += 0.05) {
    const s = score(d);
    if (s > bestScore) { best = d; bestScore = s; }
  }
  return Math.abs(best) < 0.15 ? 0 : Number(best.toFixed(2));
}

/**
 * Maps a point (percent of the page) from the straightened picture back onto
 * the picture as shown, which is still turned by `deg`.
 */
export function unrotatePoint(xPct: number, yPct: number, deg: number, width: number, height: number): { x: number; y: number } {
  if (!deg) return { x: xPct, y: yPct };
  const a = (deg * Math.PI) / 180, sin = Math.sin(a), cos = Math.cos(a);
  const px = (xPct / 100) * width - width / 2, py = (yPct / 100) * height - height / 2;
  // The straightened picture was turned back by -deg, so turn the point by +deg.
  const x = px * cos - py * sin + width / 2;
  const y = px * sin + py * cos + height / 2;
  return { x: (x / width) * 100, y: (y / height) * 100 };
}

let workerPromise: Promise<any> | null = null;

/**
 * Reads the words on a page picture in the browser. English and Malay. The
 * reader and its language files load on first use (about 10 MB, then cached).
 */
export async function readPageText(canvas: HTMLCanvasElement, rules: PageRules, page = 1): Promise<LabelCandidate[]> {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d');
  if (!ctx) return [];
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, copy.width, copy.height);
  ctx.drawImage(canvas, 0, 0);
  eraseRules(ctx, rules, copy.width, copy.height);
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker(['eng', 'msa']));
    workerPromise.catch(() => { workerPromise = null; });
  }
  const worker = await workerPromise;
  const { data } = await worker.recognize(copy, {}, { blocks: true });
  return wordsToRuns(wordsFromTesseract(data), copy.width, copy.height, page);
}

export interface PictureReading {
  runs: LabelCandidate[];
  rules: PageRules;
  /** How far the picture is turned; positions planned on the straightened page must be turned back. */
  skew: number;
  width: number;
  height: number;
}

/**
 * Reads a scanned or photographed page in the browser: straightens it, finds
 * the table lines and reads the words. Everything stays on the device.
 */
export async function readPictureForm(source: CanvasImageSource & { width: number; height: number }, page = 1): Promise<PictureReading> {
  const scale = Math.min(1, 1600 / source.width);
  const w = Math.max(1, Math.round(source.width * scale)), h = Math.max(1, Math.round(source.height * scale));
  const flat = document.createElement('canvas');
  flat.width = w; flat.height = h;
  const fctx = flat.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D | null;
  if (!fctx) return { runs: [], rules: { h: [], v: [] }, skew: 0, width: w, height: h };
  fctx.fillStyle = '#fff'; fctx.fillRect(0, 0, w, h);
  fctx.drawImage(source, 0, 0, w, h);
  const skew = estimateSkew(fctx.getImageData(0, 0, w, h));
  let straight: HTMLCanvasElement = flat;
  if (skew) {
    straight = document.createElement('canvas');
    straight.width = w; straight.height = h;
    const sctx = straight.getContext('2d')!;
    sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, w, h);
    sctx.translate(w / 2, h / 2); sctx.rotate((-skew * Math.PI) / 180); sctx.drawImage(flat, -w / 2, -h / 2);
  }
  const small = document.createElement('canvas');
  const rs = Math.min(1, 1000 / w);
  small.width = Math.round(w * rs); small.height = Math.round(h * rs);
  const rctx = small.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D;
  rctx.drawImage(straight, 0, 0, small.width, small.height);
  const rules = detectRules(rctx.getImageData(0, 0, small.width, small.height));
  const runs = await readPageText(straight, rules, page);
  return { runs, rules, skew, width: w, height: h };
}
