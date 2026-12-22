import {
  PDFDocument,
  PDFFont,
  PDFPage,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  PDFName,
  PDFString,
  PDFHexString,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { matchProfileField, normaliseLabel, type ProfileFieldValues, type ProfileFieldKey } from './formFieldMatching';

/**
 * Builds real PDFs from the document editors. The original PDF is kept as it
 * is (text stays sharp and searchable), real form fields are filled in, and
 * anything the user placed on the page is drawn on top at the same spot.
 */

export interface OverlayElement {
  type: 'text' | 'signature' | 'checkbox';
  /** 1-based page number. */
  page?: number;
  pageNumber?: number;
  /** Left edge and top edge, percent of the page. */
  x: number;
  y: number;
  content: string;
  checkboxState?: 'tick' | 'cross';
  fontSize?: number;
  fontWeight?: string;
  fontStyle?: string;
  color?: string;
  width?: number;
  height?: number;
}

export interface ExportOptions {
  /** On-screen width of each page in CSS pixels, so sizes match what the user saw. */
  pageDisplayWidths?: Record<number, number>;
  /** Used when a page's on-screen width is unknown. */
  defaultPxPerPt?: number;
  /** Space between an overlay's top-left corner and where its text starts, in CSS pixels. */
  textInsetPx?: { left: number; top: number };
  /** Profile values for real PDF form fields. */
  formValues?: ProfileFieldValues;
  /** Distance from the top of a text box to its first baseline, as a share of the font size. */
  baselineRatio?: number;
}

export interface FormFieldInfo {
  name: string;
  kind: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'other';
  value: string;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function bytesToDataUrl(bytes: Uint8Array, mime = 'application/pdf'): string {
  let base64: string;
  if (typeof btoa === 'function') {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    base64 = btoa(bin);
  } else {
    base64 = Buffer.from(bytes).toString('base64');
  }
  return `data:${mime};base64,${base64}`;
}

/** True when the bytes or data URL hold a PDF (checks the file header, not the name). */
export function looksLikePdf(data: string | Uint8Array | null | undefined): boolean {
  if (!data) return false;
  if (typeof data === 'string') {
    if (data.startsWith('data:application/pdf')) return true;
    const b64 = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
    return b64.startsWith('JVBERi0');
  }
  return data.length > 4 && data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46;
}

function hexToRgb(hex?: string) {
  const m = (hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return rgb(0.06, 0.09, 0.16);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Keeps only characters the standard PDF fonts can draw, so export never fails on one symbol. */
export function toDrawableText(font: PDFFont, text: string): string {
  const replaced = (text || '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/\t/g, ' ');
  let out = '';
  for (const ch of replaced) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += '?';
    }
  }
  return out;
}

/** Lists the fillable fields in a PDF. */
export async function readPdfFormFields(bytes: Uint8Array): Promise<FormFieldInfo[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return listFields(doc);
}

function listFields(doc: PDFDocument): FormFieldInfo[] {
  let fields;
  try {
    fields = doc.getForm().getFields();
  } catch {
    return [];
  }
  return fields.map(f => {
    const name = f.getName();
    if (f instanceof PDFTextField) return { name, kind: 'text' as const, value: f.getText() || '' };
    if (f instanceof PDFCheckBox) return { name, kind: 'checkbox' as const, value: f.isChecked() ? 'yes' : '' };
    if (f instanceof PDFDropdown) return { name, kind: 'dropdown' as const, value: f.getSelected().join(', ') };
    if (f instanceof PDFRadioGroup) return { name, kind: 'radio' as const, value: f.getSelected() || '' };
    return { name, kind: 'other' as const, value: '' };
  });
}

function pickOption(options: string[], wanted: string): string | null {
  const w = normaliseLabel(wanted);
  if (!w) return null;
  return options.find(o => normaliseLabel(o) === w)
    || options.find(o => normaliseLabel(o).startsWith(w) || w.startsWith(normaliseLabel(o)))
    || null;
}

/** The hover hint a PDF author gave a field. Forms with names like "Text1" put the real label here. */
function fieldTooltip(field: { acroField: { dict: { lookup: (name: PDFName) => unknown } } }): string {
  try {
    const tu = field.acroField.dict.lookup(PDFName.of('TU'));
    if (tu instanceof PDFString || tu instanceof PDFHexString) return tu.decodeText();
  } catch {
    // No usable tooltip.
  }
  return '';
}

/**
 * Fills a PDF's real form fields from profile values. Fields that already
 * hold something are left alone. Returns the names of the fields filled.
 */
export function fillFormFields(doc: PDFDocument, values: ProfileFieldValues): string[] {
  const filled: string[] = [];
  let fields;
  try {
    fields = doc.getForm().getFields();
  } catch {
    return filled;
  }
  const gender = normaliseLabel(values.gender || '');
  for (const field of fields) {
    const name = field.getName();
    // Use the last part of a dotted name ("applicant.details.email" -> "email").
    const shortName = name.split('.').pop() || name;
    const key: ProfileFieldKey | null = matchProfileField(shortName) || matchProfileField(name) || matchProfileField(fieldTooltip(field));
    try {
      if (field instanceof PDFTextField) {
        if (!key || key === 'signature' || (field.getText() || '').trim()) continue;
        const value = values[key];
        if (!value) continue;
        const max = field.getMaxLength();
        field.setText(max ? value.slice(0, max) : value);
        filled.push(name);
      } else if (field instanceof PDFDropdown) {
        if (!key || field.getSelected().length) continue;
        const option = pickOption(field.getOptions(), values[key] || '');
        if (option) { field.select(option); filled.push(name); }
      } else if (field instanceof PDFRadioGroup) {
        if (!key || field.getSelected()) continue;
        const option = pickOption(field.getOptions(), values[key] || '');
        if (option) { field.select(option); filled.push(name); }
      } else if (field instanceof PDFCheckBox) {
        // Only gender boxes like "Male" / "Female" can be answered from a profile.
        const n = normaliseLabel(shortName);
        if (gender && !field.isChecked() && (n === gender || n === `gender ${gender}` || n === `${gender} gender`)) {
          field.check();
          filled.push(name);
        }
      }
    } catch {
      // A broken field should not stop the rest of the form.
    }
  }
  return filled;
}

async function embedImage(doc: PDFDocument, dataUrl: string) {
  const bytes = dataUrlToBytes(dataUrl);
  if (dataUrl.startsWith('data:image/png') || (bytes[0] === 0x89 && bytes[1] === 0x50)) return doc.embedPng(bytes);
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg') || (bytes[0] === 0xff && bytes[1] === 0xd8)) return doc.embedJpg(bytes);
  return null;
}

interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont }

function fontFor(fonts: Fonts, el: OverlayElement) {
  const bold = el.fontWeight === 'bold' || Number(el.fontWeight) >= 600;
  const italic = el.fontStyle === 'italic';
  return bold && italic ? fonts.boldItalic : bold ? fonts.bold : italic ? fonts.italic : fonts.regular;
}

async function drawOverlays(doc: PDFDocument, pages: PDFPage[], elements: OverlayElement[], options: ExportOptions) {
  if (!elements.length) return;
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const inset = options.textInsetPx || { left: 4, top: 2 };

  for (const el of elements) {
    const pageNo = Math.max(1, Math.round(Number(el.page ?? el.pageNumber ?? 1)) || 1);
    const page = pages[pageNo - 1];
    if (!page) continue;
    const box = page.getCropBox();
    const displayWidth = options.pageDisplayWidths?.[pageNo];
    const pxPerPt = displayWidth && displayWidth > 0 ? displayWidth / box.width : (options.defaultPxPerPt || 1.5);
    const left = box.x + (Math.min(100, Math.max(0, Number(el.x) || 0)) / 100) * box.width;
    const top = box.y + box.height - (Math.min(100, Math.max(0, Number(el.y) || 0)) / 100) * box.height;

    if (el.type === 'signature') {
      if (!el.content?.startsWith('data:image/')) continue;
      const image = await embedImage(doc, el.content).catch(() => null);
      if (!image) continue;
      const w = (el.width || 140) / pxPerPt;
      const h = el.height ? el.height / pxPerPt : w * (image.height / image.width);
      page.drawImage(image, { x: left, y: top - h, width: w, height: h });
    } else if (el.type === 'checkbox') {
      const size = (el.width || 26) / pxPerPt;
      const state = el.checkboxState || (el.content === 'cross' ? 'cross' : 'tick');
      const pad = size * 0.22;
      const x0 = left + pad, x1 = left + size - pad, y0 = top - size + pad, y1 = top - pad;
      const thickness = Math.max(1, size * 0.1);
      if (state === 'cross') {
        const red = rgb(0.86, 0.15, 0.15);
        page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness, color: red });
        page.drawLine({ start: { x: x0, y: y1 }, end: { x: x1, y: y0 }, thickness, color: red });
      } else {
        const green = rgb(0.02, 0.47, 0.34);
        const midX = left + size * 0.42, midY = y0;
        page.drawLine({ start: { x: x0, y: top - size * 0.52 }, end: { x: midX, y: midY }, thickness, color: green });
        page.drawLine({ start: { x: midX, y: midY }, end: { x: x1, y: y1 }, thickness, color: green });
      }
    } else {
      const font = fontFor(fonts, el);
      const size = (el.fontSize || 13) / pxPerPt;
      const lines = String(el.content || '').split(/\r?\n/);
      // Browsers put the first baseline about 0.945 x font size below the top of a
      // 1.2 line-height box with Helvetica/Arial, so the PDF matches the screen.
      let baseline = top - inset.top / pxPerPt - size * (options.baselineRatio ?? 0.945);
      for (const line of lines) {
        const text = toDrawableText(font, line);
        if (text.trim()) {
          page.drawText(text, { x: left + inset.left / pxPerPt, y: baseline, size, font, color: hexToRgb(el.color) });
        }
        baseline -= size * 1.25;
      }
    }
  }
}

/**
 * Makes the finished PDF. Give either the original PDF bytes or an image
 * data URL (a photo or scan), plus the elements the user placed.
 */
export async function exportDocumentPdf(
  source: { pdfBytes?: Uint8Array; imageDataUrl?: string },
  elements: OverlayElement[],
  options: ExportOptions = {},
): Promise<{ bytes: Uint8Array; filledFields: string[] }> {
  let doc: PDFDocument;
  let filledFields: string[] = [];

  if (source.pdfBytes && looksLikePdf(source.pdfBytes)) {
    doc = await PDFDocument.load(source.pdfBytes, { ignoreEncryption: true });
    if (options.formValues) filledFields = fillFormFields(doc, options.formValues);
    try {
      // Make sure filled fields show in every PDF reader.
      if (filledFields.length) doc.getForm().updateFieldAppearances();
    } catch {}
  } else if (source.imageDataUrl) {
    doc = await PDFDocument.create();
    const image = await embedImage(doc, source.imageDataUrl);
    if (!image) throw new Error('This image type cannot be turned into a PDF. Please upload a PNG or JPG.');
    const width = 595.28; // A4 width in points
    const height = width * (image.height / image.width);
    const page = doc.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  } else {
    throw new Error('No PDF or image to export.');
  }

  await drawOverlays(doc, doc.getPages(), elements, options);
  const bytes = await doc.save();
  return { bytes, filledFields };
}

/**
 * Fills a PDF's real form fields and returns the new file, so the filled
 * values can be shown on screen and kept for the download.
 */
export async function fillPdfForm(pdfBytes: Uint8Array, values: ProfileFieldValues) {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const fields = listFields(doc);
  const filled = fillFormFields(doc, values);
  if (!filled.length) return { bytes: pdfBytes, fields, filled };
  try {
    doc.getForm().updateFieldAppearances();
  } catch {}
  return { bytes: await doc.save(), fields, filled };
}
