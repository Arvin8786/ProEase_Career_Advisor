import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMailtoUrl, buildShareText, buildWhatsAppUrl, shareDocuments, uniqueFileNames, type ShareableDoc } from '../src/lib/shareDocuments';

const data = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64');
const mk = (n: number, over: Partial<ShareableDoc> = {}): ShareableDoc => ({ id: `d${n}`, title: `Doc ${n}`, fileName: 'payslip.pdf', fileType: 'application/pdf', fileData: data, ...over });

test('duplicate file names get numbered so attachments do not clash', () => {
  assert.deepEqual(uniqueFileNames([mk(1), mk(2), mk(3, { fileName: 'a/b.pdf' })]), ['payslip.pdf', 'payslip (2).pdf', 'a_b.pdf']);
});

test('one document and many documents produce a readable message', () => {
  assert.equal(buildShareText([mk(1, { category: 'payslip', companyName: 'Acme' })], { payslip: 'Payslip' }), 'Doc 1\nPayslip · Acme');
  const many = buildShareText([mk(1), mk(2)]);
  assert.match(many, /^2 documents:\n• Doc 1\n• Doc 2$/);
  assert.match(decodeURIComponent(buildWhatsAppUrl([mk(1), mk(2)], {}, true)), /Files attached separately/);
});

test('email links stay short enough for mail apps however many files are chosen', () => {
  const docs = Array.from({ length: 80 }, (_, i) => mk(i + 1, { title: `A fairly long document title number ${i + 1}` }));
  assert.ok(buildMailtoUrl(docs).length <= 1800);
  assert.match(buildMailtoUrl([mk(1)]), /^mailto:\?subject=Doc%201/);
});

test('the system share sheet gets every selected file when the browser supports it', async () => {
  let shared: any;
  const nav = { canShare: () => true, share: async (x: any) => { shared = x; } };
  const out = await shareDocuments([mk(1), mk(2)], 'whatsapp', {}, { nav });
  assert.equal(out.kind, 'shared');
  assert.deepEqual(shared.files.map((f: File) => f.name), ['payslip.pdf', 'payslip (2).pdf']);
});

test('cancelling the share sheet is not an error', async () => {
  const nav = { canShare: () => true, share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); } };
  assert.equal((await shareDocuments([mk(1)], 'email', {}, { nav })).kind, 'cancelled');
});

test('without file sharing the files download and the WhatsApp or email draft opens', async () => {
  const clicks: string[] = [];
  const doc: any = { createElement: () => ({ click() { clicks.push(this.download); }, set href(_v: string) {} }), body: { appendChild() {}, removeChild() {} } };
  (globalThis as any).URL.createObjectURL = () => 'blob:x';
  let opened = ''; const win: any = { open: (u: string) => { opened = u; }, location: { href: '' } };
  const out = await shareDocuments([mk(1), mk(2)], 'whatsapp', {}, { nav: {}, win, doc });
  assert.deepEqual(out, { kind: 'downloaded', count: 2 });
  assert.equal(clicks.length, 2);
  assert.match(opened, /^https:\/\/wa\.me\/\?text=/);
  const mail = await shareDocuments([mk(1)], 'email', {}, { nav: {}, win, doc });
  assert.equal(mail.kind, 'downloaded');
  assert.match(win.location.href, /^mailto:/);
});

test('sharing nothing is refused', async () => {
  assert.equal((await shareDocuments([], 'email')).kind, 'error');
});
