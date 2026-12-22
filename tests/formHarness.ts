/**
 * Test harness that runs sample application forms through the same steps the
 * document editors use (pdf.js text positions, ruled-line detection on the
 * rendered page, label and table planners, PDF form filling), so tests and
 * the evaluation script measure the real code path.
 *
 * Every person and number here is made up.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import JSZip from 'jszip';
import {
  buildProfileFieldValues,
  planLabelFills,
  findMissingProfileFields,
  type LabelCandidate,
  type ProfileFieldValues,
} from '../src/lib/formFieldMatching';
import { buildTableData, detectRules, planCellFills, fitLabelFills, type PageRules } from '../src/lib/cellFill';
import { fillPdfForm, readPdfFormFields } from '../src/lib/pdfExport';
import type { UserProfile } from '../src/types';

export const TODAY = new Date(2026, 11, 22);
export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
/** On-screen page size in the editor, CSS pixels. */
export const DISPLAY = { width: 714, height: 714 * (PAGE_H / PAGE_W) };

/** A made-up Malaysian job seeker with resume details and saved form answers. */
export const SAMPLE_PROFILE = {
  uid: 'test-user',
  displayName: 'Nur Aisyah binti Rahman',
  email: 'aisyah.rahman@example.com',
  phone: '+60 12-345 6789',
  address: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru',
  nationality: 'Malaysian',
  dateOfBirth: '1994-07-21',
  gender: 'Female',
  skills: ['SAP MM', 'Inventory Control', 'Excel'],
  languages: [{ name: 'Malay' }, { name: 'English' }],
  experience: [
    { id: 'e1', company: 'Kargo Pantas Sdn Bhd', position: 'Logistics Executive', startDate: '2021-03', endDate: '', description: '', isCurrent: true },
    { id: 'e2', company: 'Seri Mutiara Logistics Sdn Bhd', position: 'Inventory Analyst', startDate: '2018-01', endDate: '2021-02', description: '', isCurrent: false },
  ],
  education: [
    { id: 'd1', school: 'Universiti Teknologi Malaysia', degree: 'Bachelor of Engineering', field: 'Industrial Engineering', startDate: '2012-07', endDate: '2016-06', isCurrent: false },
  ],
  references: [],
  formAnswers: {
    idNumber: '940721-01-5678',
    race: 'Malay',
    religion: 'Islam',
    maritalStatus: 'Single',
    expectedSalary: 'RM 5,500',
    noticePeriod: '1 month',
  },
  signatureURL: '',
} as unknown as UserProfile;

export interface ExpectedField {
  /** The printed label (or form field name for fillable PDFs). */
  label: string;
  /** What should be written there; null means it must stay empty. */
  value: string | null;
}

export interface FormScore {
  name: string;
  fieldsOnForm: number;
  detected: number;
  correct: number;
  wrong: Array<{ label: string; got: string }>;
  missed: string[];
  missingFromProfile: string[];
}

export interface PlacedValue { page: number; x: number; baseline: number; value: string; key: string }

// ---------------------------------------------------------------- PDF building

interface Line { label: string; y: number; x?: number }

async function drawLabelLines(page: PDFPage, font: PDFFont, lines: Line[]) {
  for (const { label, y, x = 50 } of lines) {
    page.drawText(label, { x, y, size: 10, font });
    const start = x + font.widthOfTextAtSize(label, 10) + 6;
    const end = x < 300 ? (lines.some(l => l.y === y && (l.x || 50) > x) ? 290 : 545) : 545;
    page.drawLine({ start: { x: start, y: y - 2 }, end: { x: end, y: y - 2 }, thickness: 0.5, color: rgb(0, 0, 0) });
  }
}

/** Draws a ruled table: a header row and empty rows. */
function drawTable(page: PDFPage, font: PDFFont, bold: PDFFont, top: number, headers: string[], widths: number[], rows: number) {
  const left = 50, rowH = 22;
  const total = widths.reduce((a, b) => a + b, 0);
  for (let r = 0; r <= rows + 1; r++) {
    page.drawLine({ start: { x: left, y: top - r * rowH }, end: { x: left + total, y: top - r * rowH }, thickness: 0.8, color: rgb(0, 0, 0) });
  }
  let x = left;
  for (let c = 0; c <= widths.length; c++) {
    page.drawLine({ start: { x, y: top }, end: { x, y: top - (rows + 1) * rowH }, thickness: 0.8, color: rgb(0, 0, 0) });
    if (c < widths.length) {
      page.drawText(headers[c], { x: x + 4, y: top - 15, size: 9, font: bold });
      x += widths[c];
    }
  }
  void font;
}

/** English printed (flat) job application form with label lines and two ruled tables. */
export async function englishPrintedForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText('APPLICATION FOR EMPLOYMENT', { x: 50, y: 800, size: 15, font: bold });
  page.drawText('SECTION A: PERSONAL PARTICULARS', { x: 50, y: 772, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Full Name (as per IC):', y: 750 },
    { label: 'IC No.:', y: 728 },
    { label: 'Date of Birth:', y: 728, x: 300 },
    { label: 'Gender:', y: 706 },
    { label: 'Nationality:', y: 706, x: 300 },
    { label: 'Race:', y: 684 },
    { label: 'Religion:', y: 684, x: 300 },
    { label: 'Marital Status:', y: 662 },
    { label: 'Contact No.:', y: 640 },
    { label: 'Email Address:', y: 640, x: 300 },
    { label: 'Home Address:', y: 618 },
  ]);
  page.drawText('SECTION B: EDUCATION', { x: 50, y: 585, size: 10, font: bold });
  drawTable(page, font, bold, 575, ['Institution', 'Qualification', 'From', 'To'], [170, 175, 75, 75], 3);
  page.drawText('SECTION C: EMPLOYMENT HISTORY', { x: 50, y: 470, size: 10, font: bold });
  drawTable(page, font, bold, 460, ['Company', 'Position', 'From', 'To'], [170, 175, 75, 75], 3);
  page.drawText('SECTION D: OTHER INFORMATION', { x: 50, y: 355, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Expected Salary:', y: 333 },
    { label: 'Notice Period:', y: 333, x: 300 },
  ]);
  page.drawText('SECTION E: EMERGENCY CONTACT', { x: 50, y: 300, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Name:', y: 278 },
    { label: 'Relationship:', y: 278, x: 300 },
    { label: 'Contact No.:', y: 256 },
  ]);
  page.drawText('DECLARATION', { x: 50, y: 200, size: 10, font: bold });
  page.drawText('I declare that the information given is true and complete.', { x: 50, y: 184, size: 9, font });
  await drawLabelLines(page, font, [
    { label: 'Signature:', y: 140 },
    { label: 'Date:', y: 140, x: 300 },
  ]);
  return doc.save();
}

export const ENGLISH_PRINTED_EXPECTED: ExpectedField[] = [
  { label: 'Full Name (as per IC):', value: 'Nur Aisyah binti Rahman' },
  { label: 'IC No.:', value: '940721-01-5678' },
  { label: 'Date of Birth:', value: '21/07/1994' },
  { label: 'Gender:', value: 'Female' },
  { label: 'Nationality:', value: 'Malaysian' },
  { label: 'Race:', value: 'Malay' },
  { label: 'Religion:', value: 'Islam' },
  { label: 'Marital Status:', value: 'Single' },
  { label: 'Contact No.:', value: '+60 12-345 6789' },
  { label: 'Email Address:', value: 'aisyah.rahman@example.com' },
  { label: 'Home Address:', value: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru' },
  { label: 'Institution', value: 'Universiti Teknologi Malaysia' },
  { label: 'Qualification', value: 'Bachelor of Engineering in Industrial Engineering' },
  { label: 'From', value: 'Jul 2012' },
  { label: 'To', value: 'Jun 2016' },
  { label: 'Company', value: 'Kargo Pantas Sdn Bhd' },
  { label: 'Position', value: 'Logistics Executive' },
  { label: 'From#1b', value: 'Mar 2021' },
  { label: 'To#1b', value: 'Present' },
  { label: 'Company#2', value: 'Seri Mutiara Logistics Sdn Bhd' },
  { label: 'Position#2', value: 'Inventory Analyst' },
  { label: 'From#2b', value: 'Jan 2018' },
  { label: 'To#2b', value: 'Feb 2021' },
  { label: 'Expected Salary:', value: 'RM 5,500' },
  { label: 'Notice Period:', value: '1 month' },
  { label: 'Name:', value: null },
  { label: 'Relationship:', value: null },
  { label: 'Contact No.:#2', value: null },
  { label: 'Date:', value: '22/12/2026' },
];

/** The same layout in Malay. */
export async function malayPrintedForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText('BORANG PERMOHONAN JAWATAN', { x: 50, y: 800, size: 15, font: bold });
  page.drawText('BAHAGIAN A: MAKLUMAT DIRI', { x: 50, y: 772, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Nama Penuh (seperti dalam K/P):', y: 750 },
    { label: 'No. Kad Pengenalan:', y: 728 },
    { label: 'Tarikh Lahir:', y: 728, x: 300 },
    { label: 'Jantina:', y: 706 },
    { label: 'Warganegara:', y: 706, x: 300 },
    { label: 'Bangsa:', y: 684 },
    { label: 'Agama:', y: 684, x: 300 },
    { label: 'Taraf Perkahwinan:', y: 662 },
    { label: 'No. Telefon Bimbit:', y: 640 },
    { label: 'E-mel:', y: 640, x: 300 },
    { label: 'Alamat Rumah:', y: 618 },
  ]);
  page.drawText('BAHAGIAN B: MAKLUMAT AKADEMIK', { x: 50, y: 585, size: 10, font: bold });
  drawTable(page, font, bold, 575, ['Institusi', 'Kelayakan', 'Dari', 'Hingga'], [170, 175, 75, 75], 3);
  page.drawText('BAHAGIAN C: PENGALAMAN KERJA', { x: 50, y: 470, size: 10, font: bold });
  drawTable(page, font, bold, 460, ['Majikan', 'Jawatan', 'Dari', 'Hingga'], [170, 175, 75, 75], 3);
  page.drawText('BAHAGIAN D: MAKLUMAT LAIN', { x: 50, y: 355, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Gaji Dijangka:', y: 333 },
    { label: 'Tempoh Notis:', y: 333, x: 300 },
  ]);
  page.drawText('BAHAGIAN E: WARIS UNTUK DIHUBUNGI (KECEMASAN)', { x: 50, y: 300, size: 10, font: bold });
  await drawLabelLines(page, font, [
    { label: 'Nama:', y: 278 },
    { label: 'Hubungan:', y: 278, x: 300 },
    { label: 'No. Telefon:', y: 256 },
  ]);
  page.drawText('AKUAN', { x: 50, y: 200, size: 10, font: bold });
  page.drawText('Saya mengaku bahawa semua maklumat yang diberikan adalah benar.', { x: 50, y: 184, size: 9, font });
  await drawLabelLines(page, font, [
    { label: 'Tandatangan:', y: 140 },
    { label: 'Tarikh:', y: 140, x: 300 },
  ]);
  return doc.save();
}

export const MALAY_PRINTED_EXPECTED: ExpectedField[] = [
  { label: 'Nama Penuh (seperti dalam K/P):', value: 'Nur Aisyah binti Rahman' },
  { label: 'No. Kad Pengenalan:', value: '940721-01-5678' },
  { label: 'Tarikh Lahir:', value: '21/07/1994' },
  { label: 'Jantina:', value: 'Female' },
  { label: 'Warganegara:', value: 'Malaysian' },
  { label: 'Bangsa:', value: 'Malay' },
  { label: 'Agama:', value: 'Islam' },
  { label: 'Taraf Perkahwinan:', value: 'Single' },
  { label: 'No. Telefon Bimbit:', value: '+60 12-345 6789' },
  { label: 'E-mel:', value: 'aisyah.rahman@example.com' },
  { label: 'Alamat Rumah:', value: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru' },
  { label: 'Institusi', value: 'Universiti Teknologi Malaysia' },
  { label: 'Kelayakan', value: 'Bachelor of Engineering in Industrial Engineering' },
  { label: 'Dari', value: 'Jul 2012' },
  { label: 'Hingga', value: 'Jun 2016' },
  { label: 'Majikan', value: 'Kargo Pantas Sdn Bhd' },
  { label: 'Jawatan', value: 'Logistics Executive' },
  { label: 'Dari#1b', value: 'Mar 2021' },
  { label: 'Hingga#1b', value: 'Present' },
  { label: 'Majikan#2', value: 'Seri Mutiara Logistics Sdn Bhd' },
  { label: 'Jawatan#2', value: 'Inventory Analyst' },
  { label: 'Dari#2b', value: 'Jan 2018' },
  { label: 'Hingga#2b', value: 'Feb 2021' },
  { label: 'Gaji Dijangka:', value: 'RM 5,500' },
  { label: 'Tempoh Notis:', value: '1 month' },
  { label: 'Nama:', value: null },
  { label: 'Hubungan:', value: null },
  { label: 'No. Telefon:', value: null },
  { label: 'Tarikh:', value: '22/12/2026' },
];

/** English fillable PDF with real form boxes, including table rows. */
export async function englishFillableForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  let y = 780;
  const add = (name: string, label: string, x = 50, w = 300) => {
    page.drawText(label, { x, y: y + 6, size: 9, font });
    form.createTextField(name).addToPage(page, { x: x + 130, y, width: w, height: 18 });
  };
  const fields: Array<[string, string]> = [
    ['full_name', 'Full name'], ['nric', 'NRIC No.'], ['date_of_birth', 'Date of birth'],
    ['nationality', 'Nationality'], ['race', 'Race'], ['religion', 'Religion'], ['marital_status', 'Marital status'],
    ['mobile_no', 'Mobile no.'], ['email', 'Email'], ['address', 'Address'],
    ['expected_salary', 'Expected salary'], ['notice_period', 'Notice period'],
    ['emergency_name', 'Emergency contact name'], ['emergency_phone', 'Emergency contact phone'],
  ];
  for (const [name, label] of fields) { add(name, label); y -= 26; }
  const gender = form.createRadioGroup('gender');
  page.drawText('Gender', { x: 50, y: y + 6, size: 9, font });
  gender.addOptionToPage('Male', page, { x: 180, y, width: 12, height: 12 });
  gender.addOptionToPage('Female', page, { x: 240, y, width: 12, height: 12 });
  y -= 30;
  page.drawText('Education', { x: 50, y: y + 6, size: 10, font });
  y -= 22;
  for (let i = 1; i <= 2; i++) {
    form.createTextField(`edu${i}_institution`).addToPage(page, { x: 50, y, width: 200, height: 18 });
    form.createTextField(`edu${i}_qualification`).addToPage(page, { x: 255, y, width: 200, height: 18 });
    form.createTextField(`edu${i}_year`).addToPage(page, { x: 460, y, width: 80, height: 18 });
    y -= 22;
  }
  page.drawText('Employment history', { x: 50, y: y + 6, size: 10, font });
  y -= 22;
  for (let i = 1; i <= 2; i++) {
    form.createTextField(`emp${i}_company`).addToPage(page, { x: 50, y, width: 200, height: 18 });
    form.createTextField(`emp${i}_position`).addToPage(page, { x: 255, y, width: 200, height: 18 });
    form.createTextField(`emp${i}_period`).addToPage(page, { x: 460, y, width: 80, height: 18 });
    y -= 22;
  }
  form.createTextField('signature').addToPage(page, { x: 180, y: 80, width: 150, height: 30 });
  form.createTextField('date').addToPage(page, { x: 400, y: 80, width: 100, height: 18 });
  return doc.save();
}

export const ENGLISH_FILLABLE_EXPECTED: ExpectedField[] = [
  { label: 'full_name', value: 'Nur Aisyah binti Rahman' },
  { label: 'nric', value: '940721-01-5678' },
  { label: 'date_of_birth', value: '21/07/1994' },
  { label: 'nationality', value: 'Malaysian' },
  { label: 'race', value: 'Malay' },
  { label: 'religion', value: 'Islam' },
  { label: 'marital_status', value: 'Single' },
  { label: 'mobile_no', value: '+60 12-345 6789' },
  { label: 'email', value: 'aisyah.rahman@example.com' },
  { label: 'address', value: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru' },
  { label: 'expected_salary', value: 'RM 5,500' },
  { label: 'notice_period', value: '1 month' },
  { label: 'emergency_name', value: null },
  { label: 'emergency_phone', value: null },
  { label: 'gender', value: 'Female' },
  { label: 'edu1_institution', value: 'Universiti Teknologi Malaysia' },
  { label: 'edu1_qualification', value: 'Bachelor of Engineering in Industrial Engineering' },
  { label: 'edu1_year', value: 'Jul 2012 - Jun 2016' },
  { label: 'edu2_institution', value: null },
  { label: 'emp1_company', value: 'Kargo Pantas Sdn Bhd' },
  { label: 'emp1_position', value: 'Logistics Executive' },
  { label: 'emp1_period', value: 'Mar 2021 - Present' },
  { label: 'emp2_company', value: 'Seri Mutiara Logistics Sdn Bhd' },
  { label: 'emp2_position', value: 'Inventory Analyst' },
  { label: 'emp2_period', value: 'Jan 2018 - Feb 2021' },
  { label: 'signature', value: null },
  { label: 'date', value: '22/12/2026' },
];

/** Renders page 1 of a PDF to a PNG, like a scan or a phone photo of a printed form. */
export async function renderPdfToPng(bytes: Uint8Array, scale = 2): Promise<Uint8Array> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx as any, viewport, canvas: canvas as any }).promise;
  return new Uint8Array(canvas.toBuffer('image/png'));
}

/** Wraps a picture in a PDF with no text layer, the way a scanner saves it. */
export async function scannedPdfFromPng(png: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const img = await doc.embedPng(png);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawImage(img, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
  return doc.save();
}

// ------------------------------------------------------------- Word (.docx)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const para = (text: string, bold = false) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
const cell = (text: string, bold = false) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${para(text, bold)}</w:tc>`;
const row = (cells: string[], bold = false) => `<w:tr>${cells.map(c => cell(c, bold)).join('')}</w:tr>`;
const table = (rows: string[]) => `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>${rows.join('')}</w:tbl>`;

export async function buildDocx(bodyXml: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}<w:sectPr/></w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

/** Typical Word application form: "Label: ____" paragraphs, a label/answer table and a history table. */
export async function englishWordForm(): Promise<Uint8Array> {
  const body = [
    para('JOB APPLICATION FORM', true),
    para('Personal details', true),
    para('Full Name: ______________________________'),
    para('Date of Birth: ____________'),
    para('Email: ______________________________'),
    table([
      row(['Contact No.', '', 'IC No.', '']),
      row(['Nationality', '', 'Religion', '']),
      row(['Home Address', '', 'Marital Status', '']),
    ]),
    para('Education', true),
    table([
      row(['Institution', 'Qualification', 'From', 'To'], true),
      row(['', '', '', '']),
      row(['', '', '', '']),
    ]),
    para('Working Experience', true),
    table([
      row(['Company', 'Position', 'From', 'To'], true),
      row(['', '', '', '']),
      row(['', '', '', '']),
    ]),
    para('Expected Salary: __________'),
    para('Notice Period: __________'),
    para('Emergency Contact', true),
    table([
      row(['Name', '', 'Relationship', '']),
      row(['Contact No.', '', '', '']),
    ]),
    para('Signature: ______________          Date: ____________'),
  ].join('');
  return buildDocx(body);
}

export const ENGLISH_WORD_EXPECTED: ExpectedField[] = [
  { label: 'Full Name', value: 'Nur Aisyah binti Rahman' },
  { label: 'Date of Birth', value: '21/07/1994' },
  { label: 'Email', value: 'aisyah.rahman@example.com' },
  { label: 'Contact No.', value: '+60 12-345 6789' },
  { label: 'IC No.', value: '940721-01-5678' },
  { label: 'Nationality', value: 'Malaysian' },
  { label: 'Religion', value: 'Islam' },
  { label: 'Home Address', value: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru' },
  { label: 'Marital Status', value: 'Single' },
  { label: 'Institution', value: 'Universiti Teknologi Malaysia' },
  { label: 'Qualification', value: 'Bachelor of Engineering in Industrial Engineering' },
  { label: 'Company', value: 'Kargo Pantas Sdn Bhd' },
  { label: 'Position', value: 'Logistics Executive' },
  { label: 'Company#2', value: 'Seri Mutiara Logistics Sdn Bhd' },
  { label: 'Position#2', value: 'Inventory Analyst' },
  { label: 'Expected Salary', value: 'RM 5,500' },
  { label: 'Notice Period', value: '1 month' },
  { label: 'Name', value: null },
  { label: 'Relationship', value: null },
  { label: 'Contact No.#2', value: null },
  { label: 'Date', value: '22/12/2026' },
];

// ------------------------------------------------------------ running forms

/** Text runs at the positions the editors compute (pdf.js at scale 1.3, percent of the page). */
export async function textRuns(bytes: Uint8Array): Promise<LabelCandidate[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: LabelCandidate[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1.3 });
    const content = await page.getTextContent();
    for (const item of content.items as any[]) {
      const str = (item.str || '').trim();
      if (!str) continue;
      const [vx, vy] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      out.push({
        page: p,
        text: str,
        x: Math.max(0, Math.min(98, Number(((vx / viewport.width) * 100).toFixed(1)))),
        y: Math.max(0, Math.min(98, Number(((vy / viewport.height) * 100).toFixed(1)))),
        widthPct: Math.max(2, Number((((item.width * viewport.scale) / viewport.width) * 100).toFixed(1))),
        heightPct: Number((((item.height || 0) * viewport.scale) / viewport.height * 100).toFixed(2)) || undefined,
      });
    }
  }
  return out;
}

/** Table lines found on the rendered page, as rulesFromCanvas does in the browser. */
export async function pageRules(bytes: Uint8Array): Promise<Record<number, PageRules>> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: Record<number, PageRules> = {};
  for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1.3 });
    const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx as any, viewport, canvas: canvas as any }).promise;
    out[p] = detectRules(ctx.getImageData(0, 0, canvas.width, canvas.height) as any);
  }
  return out;
}

/** Table lines found in a picture. */
export async function imageRules(png: Uint8Array): Promise<PageRules> {
  const img = await loadImage(Buffer.from(png));
  const scale = Math.min(1, 1000 / img.width);
  const canvas = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return detectRules(ctx.getImageData(0, 0, canvas.width, canvas.height) as any);
}

/** What "Fill from my profile" places on a printed form (no AI). */
export function planPrinted(runs: LabelCandidate[], rules: Record<number, PageRules>, profile: Partial<UserProfile>) {
  const values = buildProfileFieldValues(profile, { today: TODAY });
  const sizes = { 1: DISPLAY, 2: DISPLAY, 3: DISPLAY };
  const rawPlanned = planLabelFills(runs, values);
  const cellFills = planCellFills(runs, rules, values, buildTableData(profile), sizes);
  const fitted = fitLabelFills(rawPlanned, runs, rules, sizes, cellFills);
  const placed: PlacedValue[] = [...fitted, ...cellFills].map(f => ({ page: f.page, x: f.x, baseline: f.baseline, value: f.value, key: String(f.key) }));
  return { placed, values, missing: findMissingProfileFields(runs, values) };
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Scores placed values against the expected answer for each label. A value
 * counts as correct when it sits on its label's line to the right, or inside
 * the column under a table header (the n-th "#n" label is the n-th row).
 */
export function scorePrinted(name: string, runs: LabelCandidate[], placed: PlacedValue[], expected: ExpectedField[], missing: string[] = []): FormScore {
  const used = new Set<number>();
  const score: FormScore = { name, fieldsOnForm: expected.length, detected: 0, correct: 0, wrong: [], missed: [], missingFromProfile: missing };
  const occurrences: Record<string, number> = {};
  for (const exp of expected) {
    // "Label#2" is row 2 under the header; "Label#2b" is row 2 under the second header of that name.
    const [labelText, tag = ''] = exp.label.split('#');
    const second = tag.endsWith('b');
    const nth = tag.replace(/b$/, '');
    const index = (occurrences[labelText] = (occurrences[labelText] || 0) + 1) - 1;
    const matches = runs.filter(r => norm(r.text) === norm(labelText) || norm(r.text).startsWith(norm(labelText) + ' _'))
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const label = second ? matches[1] : nth ? matches[0] : (matches[index] || matches[0]);
    if (!label) { if (exp.value) score.missed.push(exp.label); continue; }
    const isHeader = !/:$/.test(labelText.trim());
    const rowOffset = nth ? Number(nth) - 1 : 0;
    const candidates = placed.map((p, i) => ({ p, i })).filter(({ p, i }) => {
      if (used.has(i) || p.page !== label.page) return false;
      if (isHeader) {
        // Inside the column under the header, in the expected row.
        const below = p.baseline - label.y;
        return p.x >= label.x - 2 && p.x < label.x + 22 && below > 0.8 + rowOffset * 2.6 && below < 3.6 + rowOffset * 2.6;
      }
      return Math.abs(p.baseline - label.y) < 1.2 && p.x >= label.x + label.widthPct - 1 && p.x < label.x + label.widthPct + 30;
    });
    const hit = candidates.sort((a, b) => a.p.x - b.p.x)[0];
    if (!hit) {
      if (exp.value) score.missed.push(exp.label);
      continue;
    }
    used.add(hit.i);
    score.detected++;
    if (exp.value && norm(hit.p.value).includes(norm(exp.value))) score.correct++;
    else score.wrong.push({ label: exp.label, got: hit.p.value });
  }
  // Anything written where the form did not ask for it is wrong too.
  placed.forEach((p, i) => { if (!used.has(i)) score.wrong.push({ label: '(not asked)', got: p.value }); });
  return score;
}

/** Fills a fillable PDF and scores each box. */
export async function scoreFillable(name: string, bytes: Uint8Array, expected: ExpectedField[], profile: Partial<UserProfile>): Promise<FormScore> {
  const values = buildProfileFieldValues(profile, { today: TODAY });
  const { bytes: out, fields } = await fillPdfForm(bytes, values, buildTableData(profile));
  const after = Object.fromEntries((await readPdfFormFields(out)).map(f => [f.name, f.value || '']));
  const score: FormScore = { name, fieldsOnForm: fields.length, detected: 0, correct: 0, wrong: [], missed: [], missingFromProfile: [] };
  for (const exp of expected) {
    const got = String(after[exp.label] ?? '');
    if (got) score.detected++;
    if (exp.value === null) { if (got) score.wrong.push({ label: exp.label, got }); continue; }
    if (!got) score.missed.push(exp.label);
    else if (norm(got).includes(norm(exp.value))) score.correct++;
    else score.wrong.push({ label: exp.label, got });
  }
  return score;
}

export function profileValues(profile: Partial<UserProfile>): ProfileFieldValues {
  return buildProfileFieldValues(profile, { today: TODAY });
}

// ---------------------------------------------------------------- scans & photos

import { wordsToRuns, eraseRules, wordsFromTesseract, estimateSkew, unrotatePoint } from '../src/lib/ocrRuns';

/** A phone photo of a printed form: slightly turned, grey paper, uneven light, some noise. */
export async function photoFromPng(png: Uint8Array, degrees = 0.6): Promise<Uint8Array> {
  const img = await loadImage(Buffer.from(png));
  const w = 1240, hgt = Math.round(1240 * (img.height / img.width));
  const canvas = createCanvas(w, hgt);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d9d6cf';
  ctx.fillRect(0, 0, w, hgt);
  ctx.translate(w / 2, hgt / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.globalAlpha = 0.92;
  ctx.drawImage(img, -w / 2, -hgt / 2, w, hgt);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  // Shadow across one corner, then light noise.
  const grad = ctx.createLinearGradient(0, 0, w, hgt);
  grad.addColorStop(0, 'rgba(0,0,0,0.10)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, hgt);
  const data = ctx.getImageData(0, 0, w, hgt);
  let seed = 7;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const n = ((seed % 30) - 15);
    data.data[i] = Math.max(0, Math.min(255, data.data[i] + n));
    data.data[i + 1] = Math.max(0, Math.min(255, data.data[i + 1] + n));
    data.data[i + 2] = Math.max(0, Math.min(255, data.data[i + 2] + n));
  }
  ctx.putImageData(data, 0, 0);
  return new Uint8Array(canvas.toBuffer('image/jpeg' as any));
}

let ocrWorker: any = null;
export const TESSDATA = process.env.TESSDATA_DIR || '/home/claude/tessdata';

/** Reads a picture the way readPageText does in the browser (lines erased, English and Malay). */
export async function ocrRuns(image: Uint8Array, rules: PageRules): Promise<LabelCandidate[]> {
  const { createWorker } = await import('tesseract.js');
  if (!ocrWorker) ocrWorker = await createWorker(['eng', 'msa'], 1, { langPath: TESSDATA, cachePath: '/tmp/tesscache' });
  const img = await loadImage(Buffer.from(image));
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, img.width, img.height);
  ctx.drawImage(img, 0, 0);
  eraseRules(ctx as any, rules, img.width, img.height);
  const { data } = await ocrWorker.recognize(canvas.toBuffer('image/png'), {}, { blocks: true });
  return wordsToRuns(wordsFromTesseract(data), img.width, img.height, 1);
}

export async function stopOcr() {
  if (ocrWorker) { await ocrWorker.terminate(); ocrWorker = null; }
}

/**
 * The browser's steps for a picture: straighten it, find table lines, read the
 * words, plan the answers, then turn the positions back onto the picture.
 */
export async function planPicture(image: Uint8Array, profile: Partial<UserProfile>) {
  const img = await loadImage(Buffer.from(image));
  const scale = Math.min(1, 1600 / img.width);
  const w = Math.round(img.width * scale), hh = Math.round(img.height * scale);
  const src = createCanvas(w, hh);
  const sctx = src.getContext('2d');
  sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, w, hh);
  sctx.drawImage(img, 0, 0, w, hh);
  const skew = estimateSkew(sctx.getImageData(0, 0, w, hh) as any);
  const straight = createCanvas(w, hh);
  const ctx = straight.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh);
  ctx.translate(w / 2, hh / 2); ctx.rotate((-skew * Math.PI) / 180); ctx.drawImage(src, -w / 2, -hh / 2); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const png = new Uint8Array(straight.toBuffer('image/png'));
  const rules = await imageRules(png);
  const runs = await ocrRuns(png, rules);
  const planned = planPrinted(runs, { 1: rules }, profile);
  const placed = planned.placed.map(p => { const q = unrotatePoint(p.x, p.baseline, skew, w, hh); return { ...p, x: q.x, baseline: q.y }; });
  return { ...planned, placed, skew, runs, rules };
}
