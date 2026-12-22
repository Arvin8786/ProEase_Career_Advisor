import * as h from '../tests/formHarness';

const show = (s: h.FormScore) => {
  console.log(`\n== ${s.name}: ${s.fieldsOnForm} fields, ${s.correct} right, ${s.wrong.length} wrong, ${s.missed.length} missed`);
  if (s.wrong.length) console.log('  wrong:', s.wrong);
  if (s.missed.length) console.log('  missed:', s.missed);
};

const p = h.SAMPLE_PROFILE;
for (const [name, make, expected] of [
  ['English printed PDF', h.englishPrintedForm, h.ENGLISH_PRINTED_EXPECTED],
  ['Malay printed PDF', h.malayPrintedForm, h.MALAY_PRINTED_EXPECTED],
] as const) {
  const bytes = await make();
  const runs = await h.textRuns(bytes);
  const rules = await h.pageRules(bytes);
  const { placed, missing } = h.planPrinted(runs, rules, p);
  show(h.scorePrinted(name, runs, placed, expected as any, missing));
  console.log('  placed:', placed.map(x => `${x.key}=${x.value.slice(0, 30)} @${x.x.toFixed(1)},${x.baseline.toFixed(1)}`).join(' | '));
}
show(await h.scoreFillable('English fillable PDF', await h.englishFillableForm(), h.ENGLISH_FILLABLE_EXPECTED, p));
const png = await h.renderPdfToPng(await h.englishPrintedForm());
const scan = await h.scannedPdfFromPng(png);
console.log('\nScanned PDF text runs:', (await h.textRuns(scan)).length, ' rules:', JSON.stringify((await h.pageRules(scan))[1]).length);
for (const [name, make, expected] of [
  ['English scan', h.englishPrintedForm, h.ENGLISH_PRINTED_EXPECTED],
  ['Malay scan', h.malayPrintedForm, h.MALAY_PRINTED_EXPECTED],
] as const) {
  const digital = await make();
  const truth = await h.textRuns(digital);
  const png = await h.renderPdfToPng(digital, 2);
  for (const [kind, image] of [['scan', png], ['photo', await h.photoFromPng(png)]] as const) {
    const { placed, missing, skew } = await h.planPicture(image, p);
    console.log('skew', skew);
    show(h.scorePrinted(`${name.replace('scan', kind)} (on-device reading)`, truth, placed, expected as any, missing));
  }
}
await h.stopOcr();

// Word form
import mammoth from 'mammoth';
import { fillDocx } from '../src/lib/docxFill';
import { buildTableData } from '../src/lib/cellFill';
{
  const docx = await h.englishWordForm();
  const res = await fillDocx(docx, h.profileValues(p), buildTableData(p));
  const text = (await mammoth.extractRawText({ buffer: Buffer.from(res.bytes) })).value;
  console.log('\n== Word fills:', res.fills.length, 'gaps:', res.gaps.map(g => g.key));
  console.log(res.fills.map(f => `${f.label} -> ${f.value}`).join('\n'));
  console.log(text.split('\n').filter(Boolean).join(' | '));
}
