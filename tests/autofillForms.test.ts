/**
 * Real-path checks of "Fill from my profile" on sample application forms:
 * printed PDFs (English and Malay), a fillable PDF, scans and photos, and a
 * Word form. Each test counts answers placed correctly, placed wrongly, and
 * missed. All personal details are made up.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import mammoth from 'mammoth';
import * as h from './formHarness';
import { buildTableData, detectRules } from '../src/lib/cellFill';
import { tableFieldTarget } from '../src/lib/pdfExport';
import { fillDocx, isWordDoc } from '../src/lib/docxFill';
import { wordsToRuns, estimateSkew, unrotatePoint } from '../src/lib/ocrRuns';
import { answersToRemember } from '../src/lib/formMemory';
import { matchProfileField, buildProfileFieldValues } from '../src/lib/formFieldMatching';
import { mergeUserProfile } from '../src/lib/profileStorage';
import type { UserProfile } from '../src/types';

const p = h.SAMPLE_PROFILE;
const assertPerfect = (score: h.FormScore, expectedRight: number) => {
  assert.deepEqual(score.wrong, [], `${score.name}: nothing written in the wrong place`);
  assert.deepEqual(score.missed, [], `${score.name}: nothing missed`);
  assert.equal(score.correct, expectedRight, `${score.name}: answers placed correctly`);
};

test('English printed form: every personal detail and both history tables are filled, emergency contact left empty', async () => {
  const bytes = await h.englishPrintedForm();
  const runs = await h.textRuns(bytes);
  const { placed } = h.planPrinted(runs, await h.pageRules(bytes), p);
  assertPerfect(h.scorePrinted('English printed', runs, placed, h.ENGLISH_PRINTED_EXPECTED), 26);
});

test('Malay printed form: Malay labels and table headings are understood', async () => {
  const bytes = await h.malayPrintedForm();
  const runs = await h.textRuns(bytes);
  const { placed } = h.planPrinted(runs, await h.pageRules(bytes), p);
  assertPerfect(h.scorePrinted('Malay printed', runs, placed, h.MALAY_PRINTED_EXPECTED), 26);
});

test('Malay labels map to the right details', () => {
  const cases: Array<[string, string | null]> = [
    ['No. Kad Pengenalan', 'idNumber'], ['Taraf Perkahwinan', 'maritalStatus'], ['Gaji Dijangka', 'expectedSalary'],
    ['Tempoh Notis', 'noticePeriod'], ['Cuti Tahunan', 'annualLeave'], ['Nama Waris', null], ['No. Telefon Waris', null],
    ['Nama Penjamin', null], ['Jawatan Dipohon', null], ['BORANG PERMOHONAN JAWATAN', null],
  ];
  for (const [label, key] of cases) assert.equal(matchProfileField(label), key, label);
});

test('Fillable PDF: numbered table rows get their own row of history, not the first job twice', async () => {
  assertPerfect(await h.scoreFillable('English fillable', await h.englishFillableForm(), h.ENGLISH_FILLABLE_EXPECTED, p), 23);
  assert.deepEqual(tableFieldTarget('emp2_company'), { table: 'jobs', index: 1, column: 'company' });
  assert.deepEqual(tableFieldTarget('Employment[3].Position'), { table: 'jobs', index: 2, column: 'position' });
  assert.deepEqual(tableFieldTarget('edu1_institution'), { table: 'education', index: 0, column: 'school' });
  assert.deepEqual(tableFieldTarget('educationYear2'), { table: 'education', index: 1, column: 'period' });
  assert.equal(tableFieldTarget('full_name'), null);
  assert.equal(tableFieldTarget('address_line_2'), null);
});

test('Thin table lines drawn between pixel rows are still found', async () => {
  const canvas = createCanvas(600, 400);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 600, 400);
  ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
  // A 1px line at y = 100.5 shows as two grey rows.
  ctx.beginPath(); ctx.moveTo(50, 101); ctx.lineTo(550, 101); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(50, 200.5); ctx.lineTo(550, 200.5); ctx.stroke();
  const rules = detectRules(ctx.getImageData(0, 0, 600, 400) as any);
  assert.equal(rules.h.length, 2);
});

test('A photo turned by a small angle is measured and positions are turned back', async () => {
  const png = await h.renderPdfToPng(await h.englishPrintedForm(), 1.5);
  const photo = await h.photoFromPng(png, 1.2);
  const { loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(Buffer.from(photo));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext('2d').drawImage(img, 0, 0);
  const skew = estimateSkew(canvas.getContext('2d').getImageData(0, 0, img.width, img.height) as any);
  assert.ok(Math.abs(Math.abs(skew) - 1.2) < 0.3, `measured ${skew} degrees`);
  const back = unrotatePoint(50, 50, 3, 1000, 1400);
  assert.ok(Math.abs(back.x - 50) < 0.01 && Math.abs(back.y - 50) < 0.01, 'the centre stays put');
  assert.deepEqual(unrotatePoint(10, 20, 0, 1000, 1400), { x: 10, y: 20 });
});

test('Words read from a picture are grouped into labels, split at colons and wide gaps', () => {
  const W = 1000, H = 1400;
  const word = (text: string, x0: number, y0: number, x1: number, confidence = 90) => ({ text, confidence, bbox: { x0, y0, x1, y1: y0 + 20 } });
  const runs = wordsToRuns([
    word('IC', 80, 100, 100), word('No.:', 105, 100, 150), word('Date', 500, 101, 545), word('of', 550, 101, 568), word('Birth:', 573, 101, 630),
    word('________', 160, 100, 480), word('Home', 80, 140, 130), word('Address:', 135, 140, 215), word('~~', 300, 140, 320, 10),
  ], W, H);
  assert.deepEqual(runs.map(r => r.text), ['IC No.:', 'Date of Birth:', 'Home Address:']);
  assert.equal(runs[0].x, 8);
  assert.equal(runs[0].y, Number(((120 / H) * 100).toFixed(1)));
});

const ocrReady = existsSync(h.TESSDATA) || !!process.env.RUN_OCR_TESTS;

test('Scans and photos: words are read on the device, then filled like a printed form', { skip: ocrReady ? false : 'language files for on-device reading are not on this machine' }, async () => {
  try {
    for (const [name, make, expected] of [
      ['English', h.englishPrintedForm, h.ENGLISH_PRINTED_EXPECTED],
      ['Malay', h.malayPrintedForm, h.MALAY_PRINTED_EXPECTED],
    ] as const) {
      const digital = await make();
      const truth = await h.textRuns(digital);
      const png = await h.renderPdfToPng(digital, 2);
      const scan = h.scorePrinted(`${name} scan`, truth, (await h.planPicture(png, p)).placed, expected);
      assertPerfect(scan, 26);
      const photo = h.scorePrinted(`${name} photo`, truth, (await h.planPicture(await h.photoFromPng(png), p)).placed, expected);
      assert.deepEqual(photo.wrong, [], `${name} photo: nothing in the wrong place`);
      assert.ok(photo.correct >= 24, `${name} photo: ${photo.correct} of 26 right, missed ${photo.missed.join(', ')}`);
    }
  } finally {
    await h.stopOcr();
  }
});

test('Word form: answers go into the file itself, tables row by row, emergency contact left empty', async () => {
  const docx = await h.englishWordForm();
  const res = await fillDocx(docx, h.profileValues(p), buildTableData(p));
  const text = (await mammoth.extractRawText({ buffer: Buffer.from(res.bytes) })).value;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const after = (label: string, n = 0) => lines[lines.reduce<number[]>((acc, l, i) => (l === label ? [...acc, i] : acc), [])[n] + 1];
  assert.ok(lines.includes('Full Name: Nur Aisyah binti Rahman'));
  assert.ok(lines.includes('Date of Birth: 21/07/1994'));
  assert.ok(lines.includes('Expected Salary: RM 5,500'));
  assert.equal(after('IC No.'), '940721-01-5678');
  assert.equal(after('Contact No.'), '+60 12-345 6789');
  assert.equal(after('Marital Status'), 'Single');
  // History tables: titles, then row 1, then row 2.
  const jobAt = lines.indexOf('Company');
  assert.deepEqual(lines.slice(jobAt + 4, jobAt + 12), ['Kargo Pantas Sdn Bhd', 'Logistics Executive', 'Mar 2021', 'Present', 'Seri Mutiara Logistics Sdn Bhd', 'Inventory Analyst', 'Jan 2018', 'Feb 2021']);
  // The emergency table stays as it was.
  const emergencyAt = lines.indexOf('Emergency Contact');
  assert.deepEqual(lines.slice(emergencyAt + 1, emergencyAt + 4), ['Name', 'Relationship', 'Contact No.']);
  assert.ok(lines.some(l => /^Signature: _+\s+Date: 22\/12\/2026$/.test(l)), 'date filled, signature left for the person');
  assert.equal(res.fills.length, 24);
  assert.deepEqual(res.gaps, []);
  assert.ok(isWordDoc({ fileName: 'form.docx' }) && !isWordDoc({ fileName: 'form.pdf' }));
});

test('Word form: filling twice from the original never doubles an answer, and missing answers are asked for', async () => {
  const docx = await h.englishWordForm();
  const sparse = { ...p, formAnswers: {} } as unknown as UserProfile;
  const first = await fillDocx(docx, h.profileValues(sparse), buildTableData(sparse));
  assert.deepEqual(first.gaps.map(g => g.key).sort(), ['expectedSalary', 'idNumber', 'maritalStatus', 'noticePeriod', 'religion']);
  const again = await fillDocx(first.bytes, h.profileValues(p), buildTableData(p));
  const text = (await mammoth.extractRawText({ buffer: Buffer.from(again.bytes) })).value;
  assert.equal(text.split('Nur Aisyah binti Rahman').length - 1, 1, 'the name appears once');
  assert.ok(text.includes('940721-01-5678'), 'a newly saved answer fills on the next run');
});

test('Malay Word form', async () => {
  const { buildDocx } = h;
  const para = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const cell = (t: string) => `<w:tc>${para(t)}</w:tc>`;
  const row = (cells: string[]) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
  const docx = await buildDocx([
    para('BORANG PERMOHONAN JAWATAN'),
    para('Nama Penuh: ____________'),
    para('No. Kad Pengenalan: ____________'),
    `<w:tbl>${row(['Institusi', 'Kelayakan', 'Dari', 'Hingga'])}${row(['', '', '', ''])}</w:tbl>`,
    para('WARIS (KECEMASAN)'),
    para('Nama: ____________'),
    para('Tarikh: ________'),
  ].join(''));
  const res = await fillDocx(docx, h.profileValues(p), buildTableData(p));
  const text = (await mammoth.extractRawText({ buffer: Buffer.from(res.bytes) })).value;
  assert.match(text, /Nama Penuh: Nur Aisyah binti Rahman/);
  assert.match(text, /No\. Kad Pengenalan: 940721-01-5678/);
  assert.match(text, /Universiti Teknologi Malaysia/);
  assert.match(text, /Nama: _+/, 'the next of kin name stays empty');
  assert.match(text, /Tarikh: 22\/12\/2026/);
});

test('Remembering: an answer typed once fills the next, similar form', async () => {
  // First form: the profile has no IC number, so it is reported as missing.
  const noId = { ...p, formAnswers: { ...(p as any).formAnswers, idNumber: '' } } as unknown as UserProfile;
  const english = await h.englishPrintedForm();
  const first = h.planPrinted(await h.textRuns(english), await h.pageRules(english), noId);
  assert.ok(first.missing.includes('idNumber'));
  assert.ok(!first.placed.some(x => x.key === 'idNumber'));
  // The person types it once; it is kept with the profile's form answers.
  const kept = answersToRemember([{ key: 'idNumber', value: ' 940721-01-5678 ' }], (noId as any).formAnswers);
  assert.deepEqual(kept, { idNumber: '940721-01-5678' });
  const updated = { ...noId, formAnswers: { ...(noId as any).formAnswers, ...kept } } as unknown as UserProfile;
  // A different form (the Malay one) now fills it with no typing.
  const malay = await h.malayPrintedForm();
  const runs = await h.textRuns(malay);
  const second = h.planPrinted(runs, await h.pageRules(malay), updated);
  const score = h.scorePrinted('Malay after remembering', runs, second.placed, h.MALAY_PRINTED_EXPECTED);
  assert.equal(score.correct, 26);
});

test('Remembering: only form answers that changed are kept', () => {
  const saved = { noticePeriod: '1 month' };
  assert.deepEqual(answersToRemember([
    { key: 'noticePeriod', value: '1 month' },
    { key: 'noticePeriod', value: '2 months' },
    { key: 'fullName', value: 'Someone Else' },
    { key: 'expectedSalary', value: '' },
    { key: undefined, value: 'loose text' },
  ], saved), { noticePeriod: '2 months' });
});

test('Remembering: answers saved on this device survive a cloud copy that lacks them', () => {
  const local = { uid: 'u', displayName: 'Nur Aisyah binti Rahman', formAnswers: { idNumber: '940721-01-5678' } } as any;
  const cloud = { uid: 'u', email: 'aisyah.rahman@example.com', displayName: 'Nur Aisyah binti Rahman' };
  const merged = mergeUserProfile(local, cloud);
  assert.deepEqual((merged as any).formAnswers, { idNumber: '940721-01-5678' });
  assert.equal(buildProfileFieldValues(merged).idNumber, '940721-01-5678');
});
