import assert from 'node:assert/strict';
import test from 'node:test';
import { buildKnownDetails, choiceWordsFor, dropOverlaps, parseAiPlacements } from '../src/lib/aiFormReader';
import { buildTableData, planCellFills, type PageRules } from '../src/lib/cellFill';
import { buildProfileFieldValues, matchProfileField, valueForLabel } from '../src/lib/formFieldMatching';

const profile: any = {
  displayName: 'Arvin Kumar', email: 'arvin@example.com', phone: '80308397', gender: 'Male', dateOfBirth: '1990-04-21', nationality: 'Singaporean',
  formAnswers: { idNumber: 'S1234567A', race: 'Indian', religion: 'Hindu', maritalStatus: 'Married', drivingLicence: 'Class 3, Class 2A', willingShift: 'Yes' },
  education: [], experience: [], skills: ['SAP'], languages: [],
  references: [{ id: 'r1', name: 'Krisna Kumaari', relationship: 'Manager', company: 'Acme', position: 'Director', phone: '010-375 5741', email: 'k@acme.com' }],
};

test('every detail a form commonly asks for is a profile value', () => {
  const v = buildProfileFieldValues(profile, { today: new Date('2026-01-01') });
  assert.equal(v.idNumber, 'S1234567A');
  assert.equal(v.race, 'Indian');
  assert.equal(v.religion, 'Hindu');
  assert.equal(v.maritalStatus, 'Married');
  assert.equal(v.gender, 'Male');
  assert.equal(v.dateOfBirth, '21/04/1990');
  assert.equal(matchProfileField('NRIC / FIN No.'), 'idNumber');
  assert.equal(matchProfileField('Marital Status'), 'maritalStatus');
  assert.equal(valueForLabel('idNumber', 'Last 4 Characters of your NRIC', v), '567A');
  assert.equal(valueForLabel('idNumber', 'NRIC No.', v), 'S1234567A');
});

test('AI placements are kept only when the profile supports them', () => {
  const v = buildProfileFieldValues(profile);
  const known = buildKnownDetails(v, buildTableData(profile), profile);
  const raw = [
    { type: 'text', fieldName: 'Email', content: 'arvin@example.com', page: 1, x: 40, y: 30 },
    { type: 'text', fieldName: 'Pet name', content: 'Rex the dog', page: 1, x: 40, y: 34 },
    { type: 'text', fieldName: 'Period', content: '03/21 - 05/23', page: 1, x: 40, y: 38 },
    { type: 'checkbox', fieldName: 'Gender: Male', page: 1, x: 20, y: 50 },
    { type: 'checkbox', fieldName: 'Smoker: Yes', page: 1, x: 20, y: 54 },
  ];
  const kept = parseAiPlacements(raw, known, choiceWordsFor(v), 1);
  assert.deepEqual(kept.map(k => k.label), ['Email', 'Period', 'Gender: Male']);
});

test('AI placements that repeat a filled box are dropped', () => {
  const ai = [{ type: 'text' as const, page: 1, x: 40, y: 30.5, content: 'x', label: 'a' }, { type: 'text' as const, page: 1, x: 40, y: 60, content: 'y', label: 'b' }];
  assert.deepEqual(dropOverlaps(ai, [{ page: 1, x: 42, y: 30 }]).map(a => a.label), ['b']);
});

test('a referees table is filled row by row, with the relationship', () => {
  const run = (text: string, x: number, y: number) => ({ page: 1, text, x, y, widthPct: text.length * 0.9, heightPct: 1.5 });
  const rules: PageRules = {
    h: [{ y: 20, x0: 10, x1: 90 }, { y: 25, x0: 10, x1: 90 }, { y: 32, x0: 10, x1: 90 }],
    v: [10, 35, 55, 75, 90].map(x => ({ x, y0: 20, y1: 32 })),
  };
  const runs = [run('Name', 11, 23.5), run('Relationship', 36, 23.5), run('Company', 56, 23.5), run('Contact No.', 76, 23.5)];
  const fills = planCellFills(runs, { 1: rules }, buildProfileFieldValues(profile), buildTableData(profile), { 1: { width: 800, height: 1100 } });
  const vals = fills.map(f => f.value);
  assert.ok(vals.includes('Krisna Kumaari') && vals.includes('Manager') && vals.includes('Acme') && vals.includes('010-375 5741'));
  assert.ok(fills.every(f => f.baseline > 25 && f.baseline < 32));
});
