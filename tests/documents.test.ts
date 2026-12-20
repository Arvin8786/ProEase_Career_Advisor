import assert from 'node:assert/strict';
import test from 'node:test';
import {
  workHistoryPrompt,
  calculateLastWorkingDay,
  formatDateRange,
  formatResumeMonth,
  generateAtsCoverLetter,
  generateAtsResignationLetter,
  generateAtsResume,
  generateAtsTailoredResume,
  noticePeriodToDays,
} from '../src/lib/atsDocumentGenerator';
import { calculateReadinessScore } from '../src/lib/profileUtils';
import { parseSafeJson } from '../src/lib/aiUtils';
import type { UserProfile } from '../src/types';

const profile = (overrides: Partial<UserProfile> = {}): UserProfile => ({
  uid: 'u1',
  displayName: 'Aisha Rahman',
  email: 'aisha@example.com',
  phone: '+60 12 345 6789',
  address: 'Johor Bahru',
  professionalSummary: 'Operations professional with six years in warehouse and distribution, focused on process improvement.',
  experience: [{ id: 'e1', company: 'Northwind', position: 'Logistics Officer', startDate: '2022-02', description: 'Coordinated shipments\n- Cut picking errors', isCurrent: true }],
  education: [{ id: 'd1', school: 'City Polytechnic', degree: 'Diploma', field: 'Supply Chain', startDate: '2016', endDate: '2019', isCurrent: false }],
  skills: ['Inventory control', 'SAP', 'Excel'],
  references: [],
  languages: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

test('resumes use the entered history and never invent dates or placeholders', () => {
  const resume = generateAtsResume(profile({
    experience: [{ id: 'e2', company: 'Acme', position: 'Clerk', startDate: '', description: 'Filed records', isCurrent: false }],
    education: [{ id: 'd2', school: 'Night School', degree: '', field: '', startDate: '', isCurrent: false }],
  }));
  assert.match(resume, /# AISHA RAHMAN/);
  assert.match(resume, /### Clerk \| Acme/);
  assert.match(resume, /### Night School/);
  for (const invented of ['2018', '2022', '2024', 'Organization', 'Field of Study', 'University']) {
    assert.ok(!resume.includes(invented), `resume should not contain "${invented}"`);
  }
  assert.ok(!resume.includes('**'), 'markdown emphasis is cleaned for ATS output');
});

test('resume lists current roles as Present and turns description lines into bullets', () => {
  const resume = generateAtsResume(profile());
  assert.match(resume, /Feb 2022 - Present/);
  assert.match(resume, /• Coordinated shipments\n• Cut picking errors/);
  assert.match(resume, /Diploma in Supply Chain\nCity Polytechnic \| 2016 - 2019/);
});

test('tailored resume names the target role and company', () => {
  const resume = generateAtsTailoredResume(profile(), 'Warehouse Manager', 'Globex');
  assert.match(resume, /TARGET POSITION: WAREHOUSE MANAGER — GLOBEX/);
  assert.match(resume, /References are available upon Request/);
});

test('cover letter addresses the company and role', () => {
  const letter = generateAtsCoverLetter(profile(), 'Globex', 'Warehouse Manager', '2026-12-01');
  assert.match(letter, /RE: Application for Warehouse Manager Position/);
  assert.match(letter, /December 1, 2026/);
  assert.match(letter, /Logistics Officer at Northwind/);
});

test('notice periods read the whole number and unit', () => {
  assert.equal(noticePeriodToDays('1 month'), 30);
  assert.equal(noticePeriodToDays('2 weeks'), 14);
  assert.equal(noticePeriodToDays('17 days'), 17);
  assert.equal(noticePeriodToDays('12 months'), 360);
  assert.equal(noticePeriodToDays('one week'), 7);
  assert.equal(noticePeriodToDays('45'), 45);
  assert.equal(noticePeriodToDays('as agreed'), 30);
});

test('resignation letter counts calendar days from the notice date', () => {
  const { lastWorkingDay, daysCount } = calculateLastWorkingDay('2026-03-01', '30 days');
  assert.equal(daysCount, 30);
  assert.equal(lastWorkingDay, 'Tuesday, March 31, 2026');
  const letter = generateAtsResignationLetter(profile(), 'Northwind', '2 weeks', '', '15/01/2026');
  assert.match(letter, /January 15, 2026/);
  assert.match(letter, /Thursday, January 29, 2026/);
});

test('date ranges leave out what was not entered', () => {
  assert.equal(formatDateRange('2020', '2021', false), '2020 - 2021');
  assert.equal(formatDateRange('2020', '', true), '2020 - Present');
  assert.equal(formatDateRange('', '', false), '');
  assert.equal(formatDateRange('', '', true), 'Present');
});

test('profile completeness reflects the sections filled in', () => {
  assert.equal(calculateReadinessScore(null), 0);
  assert.equal(calculateReadinessScore(profile()), 100);
  assert.equal(calculateReadinessScore(profile({ experience: [], skills: ['SAP'], professionalSummary: '' })), 47.5);
});

test('AI replies are parsed even when wrapped in code fences or text', () => {
  assert.deepEqual(parseSafeJson('```json\n[{"a":1}]\n```'), [{ a: 1 }]);
  assert.deepEqual(parseSafeJson('Here you go: {"ok":true} thanks'), { ok: true });
  assert.deepEqual(parseSafeJson('<!doctype html><p>gateway</p>', []), []);
});

test('roles without a description get no invented bullet points', () => {
  const resume = generateAtsResume(profile({
    experience: [{ id: 'e3', company: 'Acme', position: 'Clerk', startDate: '2020-01', description: '', isCurrent: true }],
  }));
  assert.match(resume, /### Clerk \| Acme/);
  for (const filler of ['Spearheaded', 'Partnered with cross-functional', 'Monitored performance']) {
    assert.ok(!resume.includes(filler), `resume should not contain "${filler}"`);
  }
  const tailored = generateAtsTailoredResume(profile({
    experience: [{ id: 'e3', company: 'Acme', position: 'Clerk', startDate: '2020-01', description: '', isCurrent: true }],
  }), 'Supervisor');
  for (const filler of ['Delivered mission-critical', 'Applied modern technical', 'Mentored junior staff']) {
    assert.ok(!tailored.includes(filler), `tailored resume should not contain "${filler}"`);
  }
});

test('an empty work history leaves out the experience section and any made-up summary', () => {
  const resume = generateAtsResume(profile({ experience: [], professionalSummary: '' }));
  assert.ok(!resume.includes('PROFESSIONAL EXPERIENCE'));
  assert.ok(!resume.includes('PROFESSIONAL SUMMARY'));
  assert.ok(!resume.includes('Results-driven'));
});

test('the user is told plainly when work history is missing or thin', () => {
  assert.match(workHistoryPrompt({ experience: [] }) || '', /haven't added any work history/);
  assert.match(workHistoryPrompt({ experience: [{ id: 'a', company: 'A', position: 'B', startDate: '', description: '', isCurrent: false }] }) || '', /One of your roles/);
  assert.equal(workHistoryPrompt({ experience: [{ id: 'a', company: 'A', position: 'B', startDate: '', description: 'Did things', isCurrent: false }] }), null);
});

test('stored months print as readable resume dates', () => {
  assert.equal(formatDateRange('2021-03', '2023-12', false), 'Mar 2021 - Dec 2023');
  assert.equal(formatDateRange('2021-03', '', true), 'Mar 2021 - Present');
  assert.equal(formatResumeMonth('2021'), '2021');
  assert.equal(formatResumeMonth('2021-13'), '2021-13');
});
