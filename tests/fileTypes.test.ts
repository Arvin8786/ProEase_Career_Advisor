import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { detectFileKind, extractFileText, rtfToText, unreadableReason } from '../src/lib/documentText';
import { recognizeUploadedDocument } from '../src/lib/documentRecognition';

const bytes = (...b: number[]) => new Uint8Array(b);

test('file type comes from the first bytes, so wrong extensions still work', () => {
  assert.equal(detectFileKind(bytes(0x25, 0x50, 0x44, 0x46), 'payslip.docx'), 'pdf');
  assert.equal(detectFileKind(bytes(0x50, 0x4b, 3, 4), 'sheet.xlsx'), 'xlsx');
  assert.equal(detectFileKind(bytes(0x50, 0x4b, 3, 4), 'letter.docx'), 'docx');
  assert.equal(detectFileKind(bytes(0x50, 0x4b, 3, 4), 'noext', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), 'xlsx');
  assert.equal(detectFileKind(bytes(0xd0, 0xcf, 0x11, 0xe0), 'old.xls'), 'xls');
  assert.equal(detectFileKind(bytes(0xd0, 0xcf, 0x11, 0xe0), 'old.doc'), 'doc');
  assert.equal(detectFileKind(bytes(0x89, 0x50, 0x4e, 0x47), 'scan'), 'image');
  assert.equal(detectFileKind(bytes(0x61), 'notes.txt'), 'text');
  assert.equal(detectFileKind(bytes(0x61), 'data.csv'), 'csv');
  assert.equal(detectFileKind(bytes(0x61), 'thing.bin'), 'unknown');
});

test('rich text and unreadable files are handled with clear messages', () => {
  assert.equal(rtfToText('{\\rtf1\\ansi Hello\\par World}'), 'Hello\nWorld');
  assert.match(unreadableReason('doc'), /\.docx or PDF/);
  assert.match(unreadableReason('unknown'), /Excel/);
});

test('an Excel payslip is read and recognised like any other document', async () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Employer', 'Tech Harbour Sdn Bhd'],
    ['PAYSLIP'],
    ['Date', '28/02/2026'],
    ['Gross salary', 5000],
    ['EPF', 550],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const file = new File([buf], 'feb-payslip.xlsx');
  const text = await extractFileText(file);
  const found = recognizeUploadedDocument(text, file.name);
  assert.equal(found.category, 'payslip');
  assert.equal(found.companyName, 'Tech Harbour Sdn Bhd');
  assert.equal(found.issueDate, '2026-02-28');
});

test('plain text and csv files are read', async () => {
  assert.match(await extractFileText(new File(['Letter of offer\nTech Harbour Sdn Bhd'], 'offer.txt')), /Letter of offer/);
  assert.match(await extractFileText(new File(['a,b\n1,2'], 'x.csv')), /a/);
});
