import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTableData, cellAround, detectRules, fitText, formatMonthYear, planCellFills, type PageRules } from '../src/lib/cellFill';
import { buildProfileFieldValues } from '../src/lib/formFieldMatching';

const profile: any = {
  displayName: 'Arvin Kumar', email: 'arvin@example.com', phone: '80308397', address: '12 Ang Mo Kio Ave 3, Singapore',
  skills: ['Logistics', 'SAP', 'Excel'],
  education: [
    { id: 'e1', school: 'Singapore Institute of Management', degree: 'Bachelor of Business', field: 'Logistics and Supply Chain Management', startDate: '2016-08', endDate: '2019-06', isCurrent: false },
    { id: 'e2', school: 'Ngee Ann Polytechnic', degree: 'Diploma', field: 'Business', startDate: '2013-04', endDate: '2016-03', isCurrent: false },
  ],
  experience: [
    { id: 'x1', company: 'Acme Logistics', position: 'Supply Chain Executive', startDate: '2021-03', isCurrent: true, description: '' },
    { id: 'x2', company: 'Beta Freight', position: 'Coordinator', startDate: '2019-07', endDate: '2021-02', isCurrent: false, description: '' },
  ],
  certifications: [{ id: 'c1', name: 'CSCP', issuer: 'APICS', date: '2022' }],
};

const run = (text: string, x: number, y: number, w = text.length * 0.9) => ({ page: 1, text, x, y, widthPct: w, heightPct: 1.5 });
const H = (y: number, x0: number, x1: number) => ({ y, x0, x1 });
const V = (x: number, y0: number, y1: number) => ({ x, y0, y1 });

// A form like the reported one: boxed personal particulars, education table, work blocks, skills box.
const rules: PageRules = {
  h: [H(20, 10, 92), H(32, 10, 92), H(40, 10, 92), H(50, 10, 92), H(54, 10, 92), H(58, 10, 92), H(62, 10, 92), H(66, 10, 92),
      H(70, 10, 92), H(80, 10, 92), H(86, 10, 92), H(92, 10, 92)],
  v: [V(10, 20, 92), V(48, 20, 40), V(60, 20, 40), V(92, 20, 92), V(48, 50, 66), V(66, 50, 66), V(78, 50, 66), V(86, 50, 66)],
};
const runs = [
  run('Full Name in BLOCK LETTERS (as in NRIC, including', 11, 22.5, 36), run('aliases)', 11, 24.5, 6),
  run('Email Address', 61, 34.5, 10),
  run('Address (Singapore) :', 11, 34.5, 16),
  run('Highest Standard /', 11, 51.5, 14), run('Qualification Obtained', 11, 53.5, 18),
  run('School /College /', 49, 51.5, 12), run('University / Institution', 49, 53.5, 16),
  run('Country', 67, 52.5, 6), run('From', 79, 51.5, 4), run('(mm/yy)', 79, 53.5, 6), run('To', 87, 51.5, 3), run('(mm/yy)', 87, 53.5, 6),
  run('Please indicate other relevant certificates and skills.', 11, 71.5, 40), run('(Incl. systems knowledge. Attach copies)', 11, 73.5, 34),
  run("1. Company's Name", 11, 81.5, 14),
];
const rulesWork: PageRules = { h: [...rules.h], v: [...rules.v, V(40, 80, 86), V(66, 80, 86)] };
runs.push(run('Position Held', 41, 81.5, 10), run('Period of Employment (mm/yy)', 67, 81.5, 20));
const sizes = { 1: { width: 800, height: 1100 } };

test('label boxes are filled below their label, inside the box', () => {
  const values = buildProfileFieldValues(profile, { today: new Date('2026-01-01') });
  const fills = planCellFills(runs, { 1: rulesWork }, values, buildTableData(profile), sizes);
  const email = fills.find(f => f.value === 'arvin@example.com')!;
  assert.ok(email, 'email filled');
  assert.ok(email.baseline > 34.5 && email.baseline < 40, 'below the label, above the box bottom');
  assert.ok(email.x >= 60 && email.x < 62);
  const name = fills.find(f => f.value === 'Arvin Kumar')!;
  assert.ok(name && name.baseline > 24.5 && name.baseline < 32);
});

test('education rows are filled in order under the column titles, using mm/yy', () => {
  const values = buildProfileFieldValues(profile);
  const fills = planCellFills(runs, { 1: rulesWork }, values, buildTableData(profile), sizes);
  const school1 = fills.find(f => /Singapore Institute/.test(f.value))!;
  const school2 = fills.find(f => /Ngee Ann/.test(f.value))!;
  assert.ok(school1 && school2, 'both schools');
  assert.ok(school1.baseline < school2.baseline, 'first row above second');
  assert.ok(school1.baseline > 54 && school1.baseline < 58, 'inside the first empty row');
  assert.ok(school1.x >= 48 && school1.x < 50);
  assert.ok(fills.some(f => f.value === '08/16' && f.x >= 78 && f.x < 80), 'from date');
  assert.ok(fills.some(f => f.value === '06/19' && f.x >= 86 && f.x < 88), 'to date');
  const degree = fills.find(f => /Bachelor of Business/.test(f.value))!;
  assert.ok(degree, 'degree in the first column');
  assert.ok(degree.x < 14);
});

test('long answers are shrunk and wrapped to stay inside their cell', () => {
  const values = buildProfileFieldValues(profile);
  const fills = planCellFills(runs, { 1: rulesWork }, values, buildTableData(profile), sizes);
  const degree = fills.find(f => /Bachelor of Business/.test(f.value))!;
  const colWidthPx = ((48 - 11 - 1.4) / 100) * 800;
  const longest = Math.max(...degree.value.split('\n').map(l => l.length));
  assert.ok(longest * degree.fontSize * 0.5 <= colWidthPx + 1, `fits: ${longest} chars at ${degree.fontSize}px in ${colWidthPx}px`);
});

test('work blocks and the skills box are filled', () => {
  const values = buildProfileFieldValues(profile);
  const fills = planCellFills(runs, { 1: rulesWork }, values, buildTableData(profile), sizes);
  assert.ok(fills.some(f => f.value === 'Acme Logistics' && f.baseline > 81.5 && f.baseline < 86));
  assert.ok(fills.some(f => f.value === 'Supply Chain Executive'));
  const skills = fills.find(f => /Logistics, SAP, Excel/.test(f.value))!;
  assert.ok(skills && skills.baseline > 73.5 && skills.baseline < 80);
  assert.match(skills.value, /CSCP/);
});

test('boxes that already hold printed text, or that the profile cannot answer, are left alone', () => {
  const values = buildProfileFieldValues({ ...profile, phone: undefined });
  const fills = planCellFills(runs, { 1: rulesWork }, values, buildTableData(profile), sizes);
  assert.ok(!fills.some(f => f.value === 'undefined'));
  assert.equal(fills.filter(f => f.value === 'arvin@example.com').length, 1);
});

test('rules are found from a rendered page image', () => {
  const w = 200, h = 200;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const px = (x: number, y: number) => { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
  for (let x = 20; x < 180; x++) { px(x, 50); px(x, 51); px(x, 120); }
  for (let y = 50; y < 120; y++) px(100, y);
  const found = detectRules({ data, width: w, height: h });
  assert.equal(found.h.length, 2);
  assert.ok(Math.abs(found.h[0].y - 25.25) < 1);
  assert.equal(found.v.length, 1);
  const cell = cellAround(found, 30, 35);
  assert.ok(cell.right <= 51 && cell.top >= 24 && cell.bottom <= 61, JSON.stringify(cell));
});

test('dates follow the column hint', () => {
  assert.equal(formatMonthYear('2021-03', 'From (mm/yy)'), '03/21');
  assert.equal(formatMonthYear('Mar 2021', 'Period (mm/yyyy)'), '03/2021');
  assert.equal(formatMonthYear('2021', 'Year'), '2021');
  assert.equal(fitText('short', 300, 40).fontSize, 13);
});

test('an answer that would run past its cell moves under the label and stays inside', async () => {
  const { fitLabelFills } = await import('../src/lib/cellFill');
  const narrow: PageRules = { h: [H(30, 10, 60), H(45, 10, 60)], v: [V(10, 30, 45), V(60, 30, 45)] };
  const label = [run('Email Address', 11, 34, 10)];
  const out = fitLabelFills([{ key: 'email', label: 'Email', page: 1, x: 40, baseline: 34, value: 'a.very.long.address@example-company.com' }], label, { 1: narrow }, sizes, Object.assign([], { headerBoxes: [] }));
  assert.equal(out.length, 1);
  assert.ok(out[0].baseline > 34, 'moved below the label');
  assert.ok(out[0].x < 12);
  assert.ok(out[0].baseline < 45);
});
