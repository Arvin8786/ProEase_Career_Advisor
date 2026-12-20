import assert from 'node:assert/strict';
import test from 'node:test';
import { heuristicExtractProfile, mergeExtractedIntoProfile } from '../src/lib/documentRecognition';

const cv = `AHMAD BIN ZAKARIA
Kuala Lumpur | +60 12-345 6789 | ahmad.z@gmail.com

PROFESSIONAL SUMMARY
Logistics executive with 6 years experience.

WORK EXPERIENCE
Senior Logistics Executive, Tech Harbour Sdn Bhd
Jan 2021 - Present
- Managed 20 drivers

Logistics Assistant | Port Klang Berhad
Mar 2018 - Dec 2020
- Handled customs paperwork

EDUCATION
Bachelor of Business Administration, Universiti Malaya
2014 - 2018

SKILLS
SAP, Excel`;

test('offline reader fills work history, education and summary from a resume', () => {
  const r = heuristicExtractProfile(cv);
  assert.equal(r.experience.length, 2);
  assert.deepEqual([r.experience[0].position, r.experience[0].company, r.experience[0].startDate, r.experience[0].isCurrent], ['Senior Logistics Executive', 'Tech Harbour Sdn Bhd', '2021-01', true]);
  assert.deepEqual([r.experience[1].company, r.experience[1].endDate], ['Port Klang Berhad', '2020-12']);
  assert.equal(r.education[0].school, 'Universiti Malaya');
  assert.equal(r.education[0].field, 'Business Administration');
  assert.match(r.professionalSummary || '', /Logistics executive/);
  assert.deepEqual(r.skills, ['SAP', 'Excel']);
});

test('offline reader takes a labelled name and address from a form-style document', () => {
  const r = heuristicExtractProfile('Name: SITI AMINAH\nAddress: 12 Jalan Ampang, Kuala Lumpur\nTel: 03-1234 5678');
  assert.equal(r.displayName, 'Siti Aminah');
  assert.equal(r.address, '12 Jalan Ampang, Kuala Lumpur');
});

test('merging the offline result does not duplicate roles already in the profile', () => {
  const r = heuristicExtractProfile(cv);
  const updates = mergeExtractedIntoProfile({ experience: [{ id: 'x', company: 'tech harbour sdn bhd', position: 'senior logistics executive', startDate: '', endDate: '', description: '', isCurrent: true } as any] }, r);
  assert.equal(updates.experience?.length, 2);
});
