import assert from 'node:assert/strict';
import test from 'node:test';
import { looksLikeForm } from '../src/lib/formFieldMatching';
import { looksLikeResume, heuristicExtractProfile } from '../src/lib/documentRecognition';

test('a form with blanks to fill is recognised as a form', () => {
  assert.equal(looksLikeForm('APPLICATION FORM\nFull Name: ____________\nIC No: ..........\nPhone:\nAddress: ________'), true);
  assert.equal(looksLikeForm('Name\t\nEmail Address\t\n'), false, 'no marker of a blank, so not guessed');
});

test('a resume or a letter is not mistaken for a form', () => {
  assert.equal(looksLikeForm('JOHN TAN\nEmail: john@x.com\nPhone: 012-3456789\nWORK EXPERIENCE\nClerk, Acme Sdn Bhd'), false);
  assert.equal(looksLikeForm('Dear Sir,\nWe are pleased to offer you the position.'), false);
});

test('resumes are recognised by their sections, letters are not', () => {
  assert.equal(looksLikeResume('A B\nWORK EXPERIENCE\nX, Y Sdn Bhd\nJan 2020 - Present\nEDUCATION\nBSc, Universiti Malaya'), true);
  assert.equal(looksLikeResume('Dear Sir, we are pleased to offer you the position of clerk.'), false);
  assert.equal(heuristicExtractProfile('A B\nWORK EXPERIENCE\nClerk, Y Sdn Bhd\nJan 2020 - Present\nEDUCATION\nBSc, Universiti Malaya\n2016 - 2019').experience.length, 1);
});
