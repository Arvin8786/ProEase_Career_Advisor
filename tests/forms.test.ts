import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { mergeUserProfile } from '../src/lib/profileStorage';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  buildProfileFieldValues,
  matchProfileField,
  planLabelFills,
  findMissingProfileFields,
  topForBaseline,
  formatProfileDate,
  type LabelCandidate,
} from '../src/lib/formFieldMatching';
import {
  exportDocumentPdf,
  fillPdfForm,
  readPdfFormFields,
  looksLikePdf,
  bytesToDataUrl,
} from '../src/lib/pdfExport';
import {
  recognizeUploadedDocument,
  findDates,
  extractContactDetails,
  extractSkillsSection,
  normalizeExtractedProfile,
  mergeExtractedIntoProfile,
  describeProfileUpdates,
  heuristicExtractProfile,
} from '../src/lib/documentRecognition';
import { groupTextIntoLines } from '../src/lib/documentText';
import type { UserProfile } from '../src/types';

// A realistic Malaysian job-seeker profile.
const profile = {
  uid: 'u1',
  displayName: 'Nur Aisyah binti Rahman',
  email: 'aisyah.rahman@example.com',
  phone: '+60 12-345 6789',
  address: '12, Jalan Melati 3, Taman Bukit Indah, 81200 Johor Bahru',
  nationality: 'Malaysian',
  dateOfBirth: '1994-07-21',
  gender: 'Female',
  visaStatus: '',
  linkedin: 'https://www.linkedin.com/in/aisyah-rahman',
  skills: ['SAP MM', 'Inventory Control', 'Excel'],
  languages: [{ name: 'Malay' }, { name: 'English' }],
  experience: [
    { id: 'e1', company: 'Kargo Pantas Sdn Bhd', position: 'Logistics Executive', startDate: '2021-03', endDate: '', description: '', isCurrent: true },
  ],
  education: [
    { id: 'd1', school: 'Universiti Teknologi Malaysia', degree: 'Bachelor of Engineering', field: 'Industrial Engineering', startDate: '2012-07', endDate: '2016-06', isCurrent: false },
  ],
  signatureURL: '',
} as unknown as UserProfile;

const TODAY = new Date(2026, 11, 13);
const values = buildProfileFieldValues(profile, { today: TODAY });

const PAGE_W = 595.28;
const PAGE_H = 841.89;
// How wide and tall the page is drawn on screen in the editor (CSS pixels).
const DISPLAY_W = 714;
const DISPLAY_H = DISPLAY_W * (PAGE_H / PAGE_W);

async function readPdf(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages: Array<{ items: Array<{ str: string; x: number; y: number; width: number }>; annotations: any[] }> = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    pages.push({
      items: (content.items as any[]).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width })),
      annotations: await page.getAnnotations(),
    });
  }
  return pages;
}

/** Turns pdf.js text items into the label positions the editors use (percent of the page). */
async function labelCandidates(bytes: Uint8Array): Promise<LabelCandidate[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: LabelCandidate[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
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
        x: (vx / viewport.width) * 100,
        y: (vy / viewport.height) * 100,
        widthPct: ((item.width * viewport.scale) / viewport.width) * 100,
      });
    }
  }
  return out;
}

/** A typical printed job application form with "Label: ______" lines. */
async function printedApplicationForm() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText('EMPLOYMENT APPLICATION FORM', { x: 60, y: 780, size: 16, font: bold });
  page.drawText('Section A: Personal Particulars', { x: 60, y: 740, size: 11, font: bold });
  const lines: Array<[string, number]> = [
    ['Full Name (as per IC):', 710],
    ['IC No.:', 685],
    ['Date of Birth:', 660],
    ['Nationality:', 635],
    ['Email Address:', 610],
    ['Contact No.:', 585],
    ['Home Address:', 560],
  ];
  for (const [label, y] of lines) {
    page.drawText(label, { x: 60, y, size: 11, font });
    page.drawLine({ start: { x: 60 + font.widthOfTextAtSize(label, 11) + 6, y: y - 2 }, end: { x: 530, y: y - 2 }, thickness: 0.6, color: rgb(0, 0, 0) });
  }
  page.drawText('Section B: Emergency Contact', { x: 60, y: 520, size: 11, font: bold });
  page.drawText('Name:', { x: 60, y: 495, size: 11, font }); // "Name" inside an emergency section
  page.drawText('Emergency Contact No.:', { x: 60, y: 470, size: 11, font });
  page.drawText('Passport No.:', { x: 60, y: 445, size: 11, font });
  page.drawText('Signature: ______________________', { x: 60, y: 160, size: 11, font });
  page.drawText('Date: ______________', { x: 360, y: 160, size: 11, font });
  return doc.save();
}

async function fillableForm() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const add = (name: string, label: string, y: number) => {
    page.drawText(label, { x: 50, y: y + 6, size: 10, font });
    const f = form.createTextField(name);
    f.addToPage(page, { x: 200, y, width: 300, height: 20 });
    return f;
  };
  add('applicant.full_name', 'Full name', 760);
  add('email', 'Email', 730);
  add('mobilePhone', 'Mobile', 700);
  add('dob', 'Date of birth', 670);
  add('applicant.details.nationality', 'Nationality', 640);
  add('emergency_contact_name', 'Emergency contact', 610);
  add('referee_phone', 'Referee phone', 580);
  add('ic_number', 'IC number', 550);
  const prefilled = add('position_applied', 'Position applied', 520);
  prefilled.setText('Warehouse Supervisor');
  add('signature', 'Signature', 490);
  const gender = form.createRadioGroup('gender');
  gender.addOptionToPage('Male', page, { x: 200, y: 450, width: 14, height: 14 });
  gender.addOptionToPage('Female', page, { x: 260, y: 450, width: 14, height: 14 });
  const sel = form.createDropdown('nationality_select');
  sel.addOptions(['Malaysian', 'Singaporean', 'Other']);
  sel.addToPage(page, { x: 200, y: 410, width: 150, height: 20 });
  return doc.save();
}

test('profile values hold only real details, in form-friendly formats', () => {
  assert.equal(values.fullName, 'Nur Aisyah binti Rahman');
  assert.equal(values.dateOfBirth, '21/07/1994');
  assert.equal(values.date, '13/12/2026');
  assert.equal(values.jobTitle, 'Logistics Executive');
  assert.equal(values.company, 'Kargo Pantas Sdn Bhd');
  assert.equal(values.qualification, 'Bachelor of Engineering in Industrial Engineering');
  assert.equal(values.visaStatus, undefined, 'an empty detail is left out, not invented');
  assert.equal(values.signature, undefined);
  const placeholder = buildProfileFieldValues({ displayName: 'User' } as any, { today: TODAY });
  assert.equal(placeholder.fullName, undefined, 'the default "User" name is never written on a form');
  assert.equal(formatProfileDate('1994-07-21'), '21/07/1994');
});

test('label matcher understands common Malaysian and Singapore form labels', () => {
  const expectations: Array<[string, string | null]> = [
    ['Full Name (as per IC)', 'fullName'],
    ['Name of Applicant', 'fullName'],
    ['Nama Penuh', 'fullName'],
    ['E-mail Address', 'email'],
    ['Contact No.', 'phone'],
    ['H/P No', 'phone'],
    ['Date of Birth', 'dateOfBirth'],
    ['Tarikh Lahir', 'dateOfBirth'],
    ['Nationality', 'nationality'],
    ['Home Address', 'address'],
    ['Current Employer', 'company'],
    ['Highest Qualification', 'qualification'],
    ['Date', 'date'],
    ['Signature', 'signature'],
    ['IC No.', 'idNumber'],
    ['NRIC Number', 'idNumber'],
    ['Passport No.', null],
    ['Race', 'race'],
    ['Religion', 'religion'],
    ['Marital Status', 'maritalStatus'],
    ['Emergency Contact Name', null],
    ['Emergency Contact No.', null],
    ['Referee Name', null],
    ['Spouse Name', null],
    ["Employer's Address", null],
    ['Company Address', null],
    ['Position Applied For', null],
    ['Bank Account No.', null],
    ['Expected Salary', 'expectedSalary'],
    ['Resignation Notice Period', 'noticePeriod'],
    ['Annual Leave Balance', 'annualLeave'],
    ['Date Joined', null],
  ];
  for (const [label, key] of expectations) {
    assert.equal(matchProfileField(label), key, `label "${label}"`);
  }
});

test('a fillable PDF gets its real form boxes filled, and boxes about other people are left alone', async () => {
  const bytes = await fillableForm();
  const { bytes: filledBytes, filled, fields } = await fillPdfForm(bytes, values);
  assert.equal(fields.length, 12);
  assert.deepEqual([...filled].sort(), [
    'applicant.details.nationality',
    'applicant.full_name',
    'dob',
    'email',
    'gender',
    'mobilePhone',
    'nationality_select',
  ]);
  const after = Object.fromEntries((await readPdfFormFields(filledBytes)).map(f => [f.name, f.value]));
  assert.equal(after['applicant.full_name'], 'Nur Aisyah binti Rahman');
  assert.equal(after['email'], 'aisyah.rahman@example.com');
  assert.equal(after['mobilePhone'], '+60 12-345 6789');
  assert.equal(after['dob'], '21/07/1994');
  assert.equal(after['gender'], 'Female');
  assert.equal(after['nationality_select'], 'Malaysian');
  assert.equal(after['emergency_contact_name'], '', 'emergency contact is someone else');
  assert.equal(after['referee_phone'], '', "a referee's phone is not the user's");
  assert.equal(after['ic_number'], '', 'ID numbers are never filled from the profile');
  assert.equal(after['position_applied'], 'Warehouse Supervisor', 'what the user already typed stays');
  assert.equal(after['signature'], '');

  // Other PDF readers see the values too.
  const [page] = await readPdf(filledBytes);
  const nameWidget = page.annotations.find(a => a.fieldName === 'applicant.full_name');
  assert.equal(nameWidget.fieldValue, 'Nur Aisyah binti Rahman');

  // A form with nothing matching is returned unchanged.
  const none = await fillPdfForm(bytes, {});
  assert.equal(none.filled.length, 0);
  assert.equal(none.bytes, bytes);
});

test('download keeps form values and the original pages', async () => {
  const bytes = await fillableForm();
  const { bytes: filledBytes } = await fillPdfForm(bytes, values);
  const { bytes: out } = await exportDocumentPdf({ pdfBytes: filledBytes }, [], {});
  const after = Object.fromEntries((await readPdfFormFields(out)).map(f => [f.name, f.value]));
  assert.equal(after['email'], 'aisyah.rahman@example.com');
  const [page] = await readPdf(out);
  assert.ok(page.items.some(i => i.str === 'Full name'), 'printed text stays real text, not a picture');
});

test('printed form: values land on the label line, after the label, and nothing is guessed', async () => {
  const bytes = await printedApplicationForm();
  const candidates = await labelCandidates(bytes);
  const fills = planLabelFills(candidates, values);
  const byKey = Object.fromEntries(fills.map(f => [f.key, f]));
  assert.deepEqual(Object.keys(byKey).sort(), ['address', 'date', 'dateOfBirth', 'email', 'fullName', 'nationality', 'phone']);
  assert.equal(fills.filter(f => f.key === 'fullName').length, 1, 'the emergency contact "Name:" is not filled with the user');
  assert.equal(fills.filter(f => f.key === 'phone').length, 1);

  // Place them the way the editor does, then make the PDF.
  const elements = fills.map(f => ({
    type: 'text' as const,
    page: f.page,
    x: f.x,
    y: topForBaseline(f.baseline, 13, DISPLAY_H, 2),
    content: f.value,
    fontSize: 13,
  }));
  const { bytes: out } = await exportDocumentPdf({ pdfBytes: bytes }, elements, {
    pageDisplayWidths: { 1: DISPLAY_W },
    textInsetPx: { left: 4, top: 2 },
  });
  const [page] = await readPdf(out);
  const find = (s: string) => page.items.find(i => i.str === s)!;
  const checks: Array<[string, string]> = [
    ['Full Name (as per IC):', 'Nur Aisyah binti Rahman'],
    ['Email Address:', 'aisyah.rahman@example.com'],
    ['Contact No.:', '+60 12-345 6789'],
    ['Date of Birth:', '21/07/1994'],
    ['Date: ______________', '13/12/2026'],
  ];
  for (const [label, value] of checks) {
    const l = find(label);
    const v = find(value);
    assert.ok(v, `${value} is written on the PDF`);
    assert.ok(Math.abs(v.y - l.y) < 1.5, `${value} sits on the same line as "${label}" (label ${l.y.toFixed(1)}, value ${v.y.toFixed(1)})`);
    const labelEnd = l.x + (label.startsWith('Date: _') ? 0 : l.width);
    assert.ok(v.x >= labelEnd, `${value} starts after its label`);
  }
  assert.ok(!page.items.some(i => i.str === 'Logistics Executive'), 'no detail is placed where the form did not ask for it');
});

test('missing profile details are reported instead of invented', async () => {
  const bytes = await printedApplicationForm();
  const candidates = await labelCandidates(bytes);
  const sparse = buildProfileFieldValues({ displayName: 'Lim Wei Jie', email: 'wj@example.com' } as any, { today: TODAY });
  const fills = planLabelFills(candidates, sparse);
  assert.deepEqual(fills.map(f => f.key).sort(), ['date', 'email', 'fullName']);
  const missing = findMissingProfileFields(candidates, sparse);
  assert.ok(missing.includes('phone') && missing.includes('address') && missing.includes('dateOfBirth'));
  assert.ok(!missing.includes('fullName'));
});

test('a label with an answer already written after it is skipped', () => {
  const candidates: LabelCandidate[] = [
    { page: 1, text: 'Name:', x: 10, y: 20, widthPct: 6 },
    { page: 1, text: 'Ahmad bin Ali', x: 18, y: 20.1, widthPct: 14 },
    { page: 1, text: 'Email: ________', x: 10, y: 24, widthPct: 20 },
    { page: 1, text: 'Please state your name and email address in block letters below.', x: 10, y: 30, widthPct: 70 },
  ];
  const fills = planLabelFills(candidates, values);
  assert.deepEqual(fills.map(f => f.key), ['email']);
});

test('signatures and ticks are drawn into the PDF, and pictures become a PDF', async () => {
  // 1x1 PNG.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const bytes = await printedApplicationForm();
  const { bytes: out } = await exportDocumentPdf({ pdfBytes: bytes }, [
    { type: 'signature', page: 1, x: 20, y: 75, content: png, width: 112, height: 45 },
    { type: 'checkbox', page: 1, x: 70, y: 40, content: 'tick', checkboxState: 'tick' },
    { type: 'text', page: 1, x: 10, y: 50, content: 'Smart “quotes” — and ✓ symbols' },
  ], { pageDisplayWidths: { 1: DISPLAY_W } });
  const reloaded = await PDFDocument.load(out);
  assert.equal(reloaded.getPageCount(), 1);
  const [page] = await readPdf(out);
  assert.ok(page.items.some(i => i.str.includes('Smart "quotes" - and ? symbols')), 'unsupported symbols never break the export');

  const fromImage = await exportDocumentPdf({ imageDataUrl: png }, [{ type: 'text', page: 1, x: 5, y: 5, content: 'Signed copy' }]);
  assert.ok(looksLikePdf(fromImage.bytes));
  const imgPages = await readPdf(fromImage.bytes);
  assert.equal(imgPages.length, 1);
  assert.ok(imgPages[0].items.some(i => i.str === 'Signed copy'));
});

test('file type is decided by content, so an old picture saved under a PDF name opens as a picture', async () => {
  const bytes = await printedApplicationForm();
  assert.ok(looksLikePdf(bytes));
  assert.ok(looksLikePdf(bytesToDataUrl(bytes)));
  assert.ok(!looksLikePdf('data:image/png;base64,iVBORw0KGgo='));
  assert.ok(!looksLikePdf(''));
});

const OFFER_LETTER = `KARGO PANTAS SDN BHD (1234567-X)
Lot 5, Jalan Perindustrian 2, 81400 Senai, Johor

Date: 3 March 2026

Private & Confidential
Puan Nur Aisyah binti Rahman

LETTER OF OFFER OF EMPLOYMENT – LOGISTICS EXECUTIVE

We are pleased to offer you the position of Logistics Executive with effect from 1 April 2026.`;

const PAYSLIP = `Gemilang Retail Bhd
PAYSLIP FOR THE MONTH OF FEBRUARY 2026
Pay Period: 01/02/2026 - 28/02/2026
Employee: Lim Wei Jie
Basic Salary 4,200.00
EPF (Employee) 462.00
SOCSO 19.75
Net Pay 3,700.25`;

const EA_FORM = `BORANG EA
PENYATA SARAAN DARIPADA PENGGAJIAN
Bagi Tahun Berakhir 31 Disember 2025
LEMBAGA HASIL DALAM NEGERI MALAYSIA
Nama Majikan: Tech Harbour Sdn. Bhd.`;

const CERT = `UNIVERSITI TEKNOLOGI MALAYSIA
This is to certify that
NUR AISYAH BINTI RAHMAN
has been awarded the degree of
Bachelor of Engineering (Industrial Engineering)
Conferred on 15 October 2016`;

const SG_CONTRACT = `CONTRACT OF EMPLOYMENT
This Employment Agreement is made on March 12, 2026 between
Harbourfront Analytics Pte. Ltd. ("the Company") and Mr Tan Boon Huat.`;

const RESIGNATION = `Seri Mutiara Logistics Sdn Bhd
12/01/2026
Dear Encik Faiz,
ACCEPTANCE OF RESIGNATION
We acknowledge receipt of your letter and accept your resignation. Your last working day will be 11 February 2026.`;

test('uploaded documents are recognised: type, company and date', () => {
  const offer = recognizeUploadedDocument(OFFER_LETTER, 'scan_0012.pdf');
  assert.equal(offer.category, 'offer_letter');
  assert.equal(offer.companyName, 'KARGO PANTAS SDN BHD');
  assert.equal(offer.issueDate, '2026-03-03');
  assert.equal(offer.title, 'Offer Letter - KARGO PANTAS SDN BHD');

  const slip = recognizeUploadedDocument(PAYSLIP, 'feb.pdf');
  assert.equal(slip.category, 'payslip');
  assert.equal(slip.companyName, 'Gemilang Retail Bhd');
  assert.equal(slip.issueDate, '2026-02-01');

  const ea = recognizeUploadedDocument(EA_FORM, 'EA_2025.pdf');
  assert.equal(ea.category, 'tax_ea_form');
  assert.equal(ea.companyName, 'Tech Harbour Sdn. Bhd.');
  assert.equal(ea.issueDate, '2025-12-31');

  const cert = recognizeUploadedDocument(CERT, 'degree.pdf');
  assert.equal(cert.category, 'education_cert');
  assert.equal(cert.issueDate, '2016-10-15');

  const contract = recognizeUploadedDocument(SG_CONTRACT, 'contract.pdf');
  assert.equal(contract.category, 'employment_contract');
  assert.equal(contract.companyName, 'Harbourfront Analytics Pte. Ltd.');
  assert.equal(contract.issueDate, '2026-03-12');

  const resign = recognizeUploadedDocument(RESIGNATION, 'letter.pdf');
  assert.equal(resign.category, 'resignation_acceptance');
  assert.equal(resign.issueDate, '2026-01-12');

  const unknown = recognizeUploadedDocument('Grocery list: rice, eggs', 'notes.txt');
  assert.equal(unknown.category, 'other');
  assert.equal(unknown.title, '');
});

test('dates in common formats are read day-first', () => {
  assert.deepEqual(findDates('12 March 2026'), ['2026-03-12']);
  assert.deepEqual(findDates('March 12, 2026'), ['2026-03-12']);
  assert.deepEqual(findDates('12/03/2026'), ['2026-03-12']);
  assert.deepEqual(findDates('2026-03-12'), ['2026-03-12']);
  assert.deepEqual(findDates('1 Ogos 2025'), ['2025-08-01']);
  assert.deepEqual(findDates('31/02/2026'), [], 'impossible dates are ignored');
});

const RESUME = `NUR AISYAH BINTI RAHMAN
Johor Bahru | +60 12-345 6789 | aisyah.rahman@example.com
linkedin.com/in/aisyah-rahman

SKILLS
SAP MM, Warehouse Management, Power BI; Forklift licence

EXPERIENCE
Logistics Executive, Kargo Pantas Sdn Bhd (Mar 2021 - Present)`;

test('contact details and skills are read without AI', () => {
  const c = extractContactDetails(RESUME);
  assert.equal(c.displayName, 'Nur Aisyah Binti Rahman');
  assert.equal(c.email, 'aisyah.rahman@example.com');
  assert.equal(c.phone, '+60 12-345 6789');
  assert.equal(c.linkedin, 'https://linkedin.com/in/aisyah-rahman');
  assert.deepEqual(extractSkillsSection(RESUME), ['SAP MM', 'Warehouse Management', 'Power BI', 'Forklift licence']);
  const basic = heuristicExtractProfile(RESUME);
  assert.equal(basic.experience.length, 1);
  assert.deepEqual([basic.experience[0].position, basic.experience[0].company, basic.experience[0].startDate, basic.experience[0].isCurrent], ['Logistics Executive', 'Kargo Pantas Sdn Bhd', '2021-03', true]);
});

test('AI results are cleaned and merged without overwriting or duplicating', () => {
  // What the AI reader typically returns for the resume above.
  const aiOutput = {
    displayName: 'Nur Aisyah binti Rahman',
    phone: '+60 12-345 6789',
    address: 'Johor Bahru',
    experience: [
      { company: 'Kargo Pantas Sdn Bhd', position: 'Logistics Executive', startDate: 'Mar 2021', endDate: 'Present', description: ['Ran inbound', 'Cut stock errors'] },
      { company: 'Seri Mutiara Logistics Sdn Bhd', position: 'Inventory Analyst', startDate: '2018', endDate: '2021-02', isCurrent: false },
      { company: '', position: '' },
    ],
    education: [
      { school: 'Universiti Teknologi Malaysia', degree: 'Bachelor of Engineering', field: 'Industrial Engineering', startDate: '2012-07', endDate: '2016-06' },
      { institution: 'Kolej Matrikulasi Johor', degree: 'Matriculation', fieldOfStudy: 'Science', startDate: '2011', endDate: '2012' },
    ],
    skills: ['SAP MM', 'sap mm', 'Power BI', ''],
  };
  const extracted = normalizeExtractedProfile(aiOutput);
  assert.equal(extracted.experience.length, 2, 'empty entries are dropped');
  for (const e of [...extracted.experience, ...extracted.education]) assert.ok(e.id, 'every entry gets an id so it can be edited');
  assert.equal(extracted.experience[0].startDate, '2021-03');
  assert.equal(extracted.experience[0].isCurrent, true);
  assert.equal(extracted.experience[0].endDate, '');
  assert.equal(extracted.experience[0].description, 'Ran inbound\nCut stock errors');
  assert.equal(extracted.experience[1].startDate, '2018-01');
  assert.equal(extracted.education[1].school, 'Kolej Matrikulasi Johor');

  const before = JSON.parse(JSON.stringify(profile));
  const updates = mergeExtractedIntoProfile(profile, extracted);
  assert.equal(updates.experience!.length, 2, 'the existing role is not added twice');
  assert.equal(updates.experience![0], profile.experience[0], 'existing roles are kept as they are');
  assert.equal(updates.experience![1].company, 'Seri Mutiara Logistics Sdn Bhd');
  assert.equal(updates.education!.length, 2);
  assert.deepEqual(updates.skills, ['SAP MM', 'Inventory Control', 'Excel', 'Power BI']);
  assert.equal(updates.displayName, undefined, 'a name the user set is not replaced');
  assert.equal(updates.phone, undefined);
  assert.equal(updates.address, undefined, 'an address the user set is not replaced');
  assert.deepEqual(JSON.parse(JSON.stringify(profile)), before, 'the profile object itself is not changed');
  assert.deepEqual(describeProfileUpdates(updates, profile), ['Add 1 role', 'Add 1 school', 'Add 1 skill']);

  const empty = mergeExtractedIntoProfile({ displayName: 'User', experience: [], education: [], skills: [] } as any, extracted);
  assert.equal(empty.displayName, 'Nur Aisyah binti Rahman', 'an empty profile does get the name');
  assert.equal(empty.address, 'Johor Bahru');
});

test('PDF text is put back into lines in reading order', () => {
  const lines = groupTextIntoLines([
    { str: 'Email:', x: 50, y: 700, width: 30 },
    { str: 'Name:', x: 50, y: 720, width: 30 },
    { str: 'Aisyah', x: 90, y: 720.5, width: 35 },
    { str: 'a@b.com', x: 90, y: 699.6, width: 40 },
  ]);
  assert.deepEqual(lines, ['Name: Aisyah', 'Email: a@b.com']);
});

test('the tailored resume uses the job title from the pasted advert', async () => {
  const { guessJobTitle } = await import('../src/lib/jobTitle');
  assert.equal(guessJobTitle('Job Title: Senior Logistics Executive\nLocation: Shah Alam'), 'Senior Logistics Executive');
  assert.equal(guessJobTitle('Warehouse Supervisor (Contract)\nWe are hiring...'), 'Warehouse Supervisor');
  assert.equal(guessJobTitle('## **Data Analyst** | Kuala Lumpur\nAbout us'), 'Data Analyst');
  assert.equal(guessJobTitle('We are a fast-growing 3PL looking for someone great to join our team in Johor.'), '');
  assert.equal(guessJobTitle(''), '');
});

test('Malay labels, bare "Contact" and signed-date labels match the right profile detail', () => {
  assert.equal(matchProfileField('No. Telefon'), 'phone');
  assert.equal(matchProfileField('No. Telefon Bimbit'), 'phone');
  assert.equal(matchProfileField('Contact'), 'phone');
  assert.equal(matchProfileField('Contact Person'), null, 'a contact person is somebody else');
  assert.equal(matchProfileField('Kewarganegaraan'), 'nationality');
  assert.equal(matchProfileField('Alamat E-mel'), 'email', 'an e-mail address is not a postal address');
  assert.equal(matchProfileField('Tandatangan'), 'signature');
  assert.equal(matchProfileField('Date Signed'), 'date', 'a signed date is a date, not the signature image');
  assert.equal(matchProfileField('Tarikh Tandatangan'), 'date');
  assert.equal(matchProfileField('Signature Date'), 'date');
  assert.equal(matchProfileField('Applicant Signature'), 'signature');
});

test('ID words after a label do not stop it matching, and ID number labels get the ID number', () => {
  assert.equal(matchProfileField('Address (as per IC)'), 'address');
  assert.equal(matchProfileField('Home Address as in NRIC'), 'address');
  assert.equal(matchProfileField('Full Name (IC)'), 'fullName');
  assert.equal(matchProfileField('Nationality (as per passport)'), 'nationality');
  assert.equal(matchProfileField('IC No'), 'idNumber', 'main fills the ID number from the profile');
  assert.equal(matchProfileField('Passport No'), null);
  assert.equal(matchProfileField('Account Name'), null);
});

test('PDF field names with digits or run-together words are recognised', () => {
  for (const [name, key] of [
    ['Address1', 'address'], ['Date1', 'date'], ['Signature1', 'signature'],
    ['emailaddress', 'email'], ['fullname', 'fullName'], ['mobileno', 'phone'],
    ['contactno', 'phone'], ['dateofbirth', 'dateOfBirth'], ['jobtitle', 'jobTitle'], ['companyname', 'company'],
  ] as const) {
    assert.equal(matchProfileField(name), key, name);
  }
  assert.equal(matchProfileField('Text1'), null, 'a meaningless field name is left alone');
});

test('a fillable PDF with a vague field name is filled from its tooltip', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  const form = doc.getForm();
  const field = form.createTextField('Text1');
  field.addToPage(page, { x: 20, y: 140, width: 200, height: 20 });
  field.acroField.dict.set(PDFName.of('TU'), PDFString.of('Mobile number'));
  const plain = form.createTextField('Text2');
  plain.addToPage(page, { x: 20, y: 100, width: 200, height: 20 });
  const bytes = await doc.save();

  const { fields, filled, bytes: out } = await fillPdfForm(bytes, { phone: '012-3456789', fullName: 'Aisyah' });
  assert.equal(fields.length, 2);
  assert.deepEqual(filled, ['Text1'], 'only the field whose tooltip names a detail is filled');
  assert.equal((await readPdfFormFields(out)).find(f => f.name === 'Text1')?.value, '012-3456789');
});

test('profile details survive the local and cloud merge and reach the form values', () => {
  const merged = mergeUserProfile(
    {
      displayName: 'Nur Aisyah', phone: '012-3456789', address: '1 Jalan Ampang',
      experience: [{ id: '1', company: 'Acme', position: 'Analyst', isCurrent: true }],
      education: [{ id: '2', school: 'UM', degree: 'BSc', field: 'Maths' }],
    } as any,
    { uid: 'u1', email: 'a@b.com', plan: 'freeTrial', displayName: '', phone: '', experience: [] },
    { uid: 'u1', email: 'a@b.com', displayName: 'Google Name' },
  );
  const values = buildProfileFieldValues(merged);
  assert.equal(values.fullName, 'Nur Aisyah');
  assert.equal(values.phone, '012-3456789');
  assert.equal(values.address, '1 Jalan Ampang');
  assert.equal(values.jobTitle, 'Analyst');
  assert.equal(values.company, 'Acme');
  assert.equal(values.qualification, 'BSc in Maths');
});

test('AI failures on the static site are explained, not reported as "try again"', async () => {
  const { explainAiFailure, resolveApiUrl } = await import('../src/lib/api');
  let failure: unknown;
  try { resolveApiUrl('/api/ai/proxy', '', 'arvin8786.github.io'); } catch (e) { failure = e; }
  assert.match(explainAiFailure(failure), /not connected on this site/);
  assert.match(explainAiFailure(new Error('Server is starting up')), /couldn't be reached/);
});

test('sign-in errors give an actionable message and popup problems fall back to redirect', async () => {
  const { describeSignInError, shouldFallBackToRedirect, isSilentSignInCode } = await import('../src/lib/signInErrors');
  assert.equal(shouldFallBackToRedirect('auth/popup-blocked'), true);
  assert.equal(shouldFallBackToRedirect('auth/operation-not-supported-in-this-environment'), true);
  assert.equal(shouldFallBackToRedirect('auth/network-request-failed'), false);
  assert.equal(isSilentSignInCode('auth/popup-closed-by-user'), true);
  assert.equal(isSilentSignInCode('auth/popup-blocked'), false);
  assert.match(describeSignInError('auth/unauthorized-domain', 'arvin8786.github.io'), /arvin8786\.github\.io.*Authorized domains/);
  assert.match(describeSignInError('auth/network-request-failed'), /internet connection/);
  assert.match(describeSignInError('auth/something-new'), /auth\/something-new/);
});

test('the Pages site is authorised with or without the trailing slash, other hosts are not', async () => {
  const { isAuthorizedHost } = await import('../src/lib/hostGuard');
  assert.equal(isAuthorizedHost('arvin8786.github.io', '/ProEase_Career_Advisor/'), true);
  assert.equal(isAuthorizedHost('arvin8786.github.io', '/ProEase_Career_Advisor'), true);
  assert.equal(isAuthorizedHost('Arvin8786.github.io', '/ProEase_Career_Advisor/x'), true);
  assert.equal(isAuthorizedHost('arvin8786.github.io', '/ProEase_Career_Advisor_copy/'), false);
  assert.equal(isAuthorizedHost('someone-else.github.io', '/ProEase_Career_Advisor/'), false);
  assert.equal(isAuthorizedHost('localhost', '/'), true);
});
