import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTurnInstructions, cleanForSpeech, countAnswers, isInterviewComplete, MAX_QUESTIONS, pickVoice, questionFocus, shouldNudge, type InterviewTurn } from '../src/lib/mockInterview';

const turns = (n: number): InterviewTurn[] => Array.from({ length: n }, (_, i) => [
  { role: 'interviewer' as const, text: `Question ${i + 1}?` }, { role: 'candidate' as const, text: `Answer ${i + 1}` },
]).flat();

test('the first turn welcomes and asks an opening question straight away', () => {
  assert.match(questionFocus(0), /opening question/);
  assert.match(buildTurnInstructions([], false), /question 1 of 8/);
});

test('questions are numbered, varied and never repeated', () => {
  const h = turns(3);
  const text = buildTurnInstructions([...h, { role: 'interviewer', text: 'Tell me about X?' }].slice(0, -1), false);
  assert.match(text, /question 4 of 8/);
  assert.match(text, /Do NOT repeat/);
  assert.match(text, /Question 2\?/);
  assert.notEqual(questionFocus(1), questionFocus(2));
});

test('the interview wraps up after the last answer and asks nothing more', () => {
  assert.equal(isInterviewComplete(turns(MAX_QUESTIONS - 1)), false);
  assert.equal(isInterviewComplete(turns(MAX_QUESTIONS)), true);
  assert.match(questionFocus(MAX_QUESTIONS - 1), /final question/);
  assert.match(questionFocus(MAX_QUESTIONS), /Ask NO further question/);
  assert.equal(countAnswers(turns(3)), 3);
});

test('a silence check-in never asks a new question', () => {
  assert.match(buildTurnInstructions(turns(2), true), /Do NOT ask a new question/);
});

test('nudges wait 30 seconds, then longer, and never while typing or finished', () => {
  const base = { elapsedMs: 31000, nudgesSoFar: 0, busy: false, typing: false, complete: false };
  assert.equal(shouldNudge({ ...base, elapsedMs: 10000 }), false);
  assert.equal(shouldNudge(base), true);
  assert.equal(shouldNudge({ ...base, nudgesSoFar: 1 }), false);
  assert.equal(shouldNudge({ ...base, nudgesSoFar: 1, elapsedMs: 50000 }), true);
  assert.equal(shouldNudge({ ...base, nudgesSoFar: 2, elapsedMs: 99000 }), false);
  assert.equal(shouldNudge({ ...base, typing: true }), false);
  assert.equal(shouldNudge({ ...base, complete: true }), false);
});

test('voice choice prefers natural English voices and speech text is cleaned', () => {
  const v = pickVoice([{ lang: 'fr-FR', name: 'Thomas' }, { lang: 'en-GB', name: 'Basic' }, { lang: 'en-US', name: 'Google US English' }]);
  assert.equal(v?.name, 'Google US English');
  assert.equal(pickVoice([{ lang: 'fr-FR', name: 'Thomas' }]), undefined);
  assert.equal(cleanForSpeech('**Great** answer [smiles]. Next: _tell me_ more'), 'Great answer . Next: tell me more');
});
