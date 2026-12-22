import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { applySheetFills, loadWorkbook, planSheetFills, sheetToView, sheetViewToHtml, workbookToBytes } from '../src/lib/spreadsheet';
import { buildProfileFieldValues } from '../src/lib/formFieldMatching';

const values = buildProfileFieldValues({ displayName: 'Aisyah Rahman', email: 'aisyah@example.com', phone: '+60 12-345 6789', address: 'Johor Bahru' } as any, { today: new Date('2026-03-01') });

async function sampleForm() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Application');
  ws.columns = [{ width: 24 }, { width: 30 }, { width: 18 }, { width: 18 }];
  ws.mergeCells('A1:D1');
  const title = ws.getCell('A1');
  title.value = 'STAFF DETAILS FORM';
  title.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D6D5B' } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 30;
  ws.getCell('A3').value = 'Full Name';
  ws.getCell('B3').border = { bottom: { style: 'thin', color: { argb: 'FF000000' } } };
  ws.getCell('A4').value = 'Email:';
  ws.getCell('A5').value = 'Address: ________';
  ws.getCell('A7').value = 'Emergency contact';
  ws.getCell('A8').value = 'Name';
  ws.getCell('A8').font = { italic: true };
  const second = wb.addWorksheet('Notes');
  second.getCell('A1').value = 'Second sheet';
  return workbookToBytes(wb);
}

test('an uploaded workbook keeps its look: merges, fills, fonts, widths and every sheet', async () => {
  const wb = await loadWorkbook(await sampleForm(), 'form.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Application', 'Notes']);
  const view = sheetToView(wb.getWorksheet('Application'));
  const first = view.rows[0].cells[0]!;
  assert.equal(first.colSpan, 4);
  assert.equal(view.rows[0].cells[1], null, 'merged-over cells are skipped');
  assert.match(first.css, /background:#1d6d5b/i);
  assert.match(first.css, /font-weight:700/);
  assert.match(first.css, /color:#ffffff/i);
  assert.equal(view.colWidths[0], Math.round(24 * 7 + 5));
  const html = sheetViewToHtml(view);
  assert.match(html, /colspan="4"/);
  assert.match(html, /STAFF DETAILS FORM/);
  assert.match(html, /border-bottom:1px solid #000000/i);
});

test('cell text is escaped so a spreadsheet cannot inject markup', async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('x').getCell('A1').value = '<img src=x onerror=alert(1)>';
  const loaded = await loadWorkbook(await workbookToBytes(wb), 'x.xlsx');
  const html = sheetViewToHtml(sheetToView(loaded.getWorksheet('x')));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('labels are filled in the empty cell beside them, in place, without touching other people or formatting', async () => {
  const wb = await loadWorkbook(await sampleForm(), 'form.xlsx');
  const fills = planSheetFills(wb, values);
  const by = Object.fromEntries(fills.map(f => [f.label, f]));
  assert.equal(by['Full Name'].address, 'B3');
  assert.equal(by['Full Name'].value, 'Aisyah Rahman');
  assert.equal(by['Email'].address, 'B4');
  assert.equal(by['Address'].address, 'A5');
  assert.equal(by['Address'].value, 'Address: Johor Bahru');
  assert.ok(!fills.some(f => f.address === 'B8'), 'the emergency contact section is left alone');

  applySheetFills(wb, fills);
  const saved = await loadWorkbook(await workbookToBytes(wb), 'form.xlsx');
  const ws = saved.getWorksheet('Application');
  assert.equal(ws.getCell('B3').value, 'Aisyah Rahman');
  assert.equal(ws.getCell('B3').border.bottom.style, 'thin', 'the underline survives');
  assert.equal(ws.getCell('A1').fill.fgColor.argb, 'FF1D6D5B');
  assert.ok(ws.getCell('A1').isMerged);
});

test('a header row of labels is filled on the row underneath, and filled cells are never overwritten', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Table');
  ['Full Name', 'Email', 'Phone'].forEach((h, i) => { ws.getCell(1, i + 1).value = h; });
  ws.getCell('B2').value = 'keep@me.com';
  const loaded = await loadWorkbook(await workbookToBytes(wb), 'table.xlsx');
  const fills = planSheetFills(loaded, values);
  assert.deepEqual(fills.map(f => f.address).sort(), ['A2', 'C2']);
});

test('a sheet with no matching labels gets no fills', async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Data').getCell('A1').value = 'Quarterly sales';
  const loaded = await loadWorkbook(await workbookToBytes(wb), 'd.xlsx');
  assert.deepEqual(planSheetFills(loaded, values), []);
});

async function recruitmentForm() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Form');
  ws.columns = [{ width: 44 }, { width: 10 }, { width: 6 }, { width: 14 }, { width: 28 }];
  const put = (addr: string, v: string) => { ws.getCell(addr).value = v; };
  put('A1', 'PERSONAL PARTICULARS');
  put('A2', 'NAME'); put('A3', 'ADDRESS'); put('A4', 'TELEPHONE NO'); put('A5', 'EMAIL');
  put('A7', 'RESIGNATION NOTICE PERIOD'); put('C7', 'EXPECTED SALARY');
  put('A9', 'ADDITIONAL INFORMATION (All questions must be answered)');
  put('A10', '1. Are you willing to work on shift?'); put('D10', 'REFEREES');
  put('A11', '2. Are you bonded by your current company?'); put('C11', '1'); put('D11', 'Name:');
  put('D12', 'Relation:');
  put('A13', '3. Have you ever been dismissed?'); put('D13', 'Contact No:');
  put('D14', 'Occupation:');
  put('C15', '2'); put('D15', 'Name:');
  put('D16', 'Relation:');
  put('D17', 'Contact No:');
  put('D18', 'Occupation:');
  put('A20', 'EMERGENCY CONTACT');
  put('A21', 'NAME'); put('A22', 'TELEPHONE NO');
  put('A24', 'DECLARATION');
  return wb;
}

test('a recruitment form: own details filled, referees from the profile, emergency contact left alone', async () => {
  const wb = await loadWorkbook(await workbookToBytes(await recruitmentForm()), 'form.xlsx');
  const referees = [
    { name: 'Krisna Kumaari', position: 'Technician', phone: '010-375 5741' },
    { name: 'Munis', position: 'Technician', phone: '+60 16-425 6513' },
  ];
  const withAnswers = buildProfileFieldValues({
    displayName: 'Aisyah Rahman', email: 'aisyah@example.com', phone: '+60 12-345 6789', address: 'Johor Bahru',
    formAnswers: { noticePeriod: '2 weeks', expectedSalary: 'RM 2,900', willingShift: 'Yes', bonded: 'No', dismissed: 'No', emergencyName: 'Krisna Kumaari', emergencyPhone: '010-375 5741' },
  } as any, { today: new Date('2026-03-01') });
  const gaps: any[] = [];
  const fills = planSheetFills(wb, withAnswers, referees, gaps);
  const at = Object.fromEntries(fills.map(f => [f.address, f.value]));
  assert.equal(at['B2'], 'Aisyah Rahman');
  assert.equal(at['B3'], 'Johor Bahru');
  assert.equal(at['B4'], '+60 12-345 6789');
  assert.equal(at['B5'], 'aisyah@example.com');
  assert.equal(at['E11'], 'Krisna Kumaari');
  assert.equal(at['E13'], '010-375 5741');
  assert.equal(at['E14'], 'Technician');
  assert.equal(at['E15'], 'Munis');
  assert.equal(at['E17'], '+60 16-425 6513');
  assert.equal(at['E12'], undefined, 'relation is not in the profile');
  assert.equal(at['B21'], 'Krisna Kumaari', 'emergency contact comes from its own saved answers');
  assert.equal(at['B22'], '010-375 5741');
  assert.equal(at['B7'], '2 weeks');
  assert.equal(at['D7'], 'RM 2,900');
  assert.equal(at['B10'], 'Yes');
  assert.equal(at['B11'], 'No');
  assert.equal(at['B13'], 'No');
  assert.notEqual(at['B2'], 'Krisna Kumaari', 'the applicant is never filled with the emergency contact');
});

test('unanswered questions are listed once so they can be answered and saved', async () => {
  const wb = await loadWorkbook(await workbookToBytes(await recruitmentForm()), 'form.xlsx');
  const gaps: any[] = [];
  planSheetFills(wb, values, [], gaps);
  const keys = gaps.map(g => g.key);
  for (const k of ['noticePeriod', 'expectedSalary', 'willingShift', 'bonded', 'dismissed', 'emergencyName', 'emergencyPhone']) assert.ok(keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.filter((k, i) => keys.indexOf(k) === i).length);
});

test('cells can be made editable and carry their address', async () => {
  const wb = await loadWorkbook(await workbookToBytes(await recruitmentForm()), 'f.xlsx');
  const view = sheetToView(wb.getWorksheet('Form'));
  assert.doesNotMatch(sheetViewToHtml(view), /contenteditable/);
  const html = sheetViewToHtml(view, new Set(), true);
  assert.match(html, /contenteditable="plaintext-only"[^>]*data-cell="B2"/);
});
