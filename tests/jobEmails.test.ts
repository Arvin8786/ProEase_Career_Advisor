import assert from 'node:assert/strict';
import test from 'node:test';
import { heuristicClassifyJobEmail, buildGmailQuery, isBlockedSender, companyFromSender } from '../src/lib/jobEmailFilter';

const c = (subject: string, snippet: string, from: string) => heuristicClassifyJobEmail(subject, snippet, from);

test('interview invitations are recognised', () => {
  const r = c('Interview invitation: Operations Executive', 'We would like to schedule an interview with you', 'Acme Careers <careers@acme.com.my>');
  assert.equal(r.status, 'Interview');
  assert.equal(r.company, 'Acme');
});

test('application confirmations, assessments, offers and rejections are recognised', () => {
  assert.equal(c('Thank you for applying to Beta Sdn Bhd', '', 'jobs@beta.com').status, 'Application Received');
  assert.equal(c('Your online assessment', 'Please complete the HackerRank test', 'noreply@hackerrank.com').status, 'Assessment');
  assert.equal(c('Your offer letter', 'We are pleased to offer you the position', 'hr@omega-corp.com').status, 'Offer');
  assert.equal(c('Update on your application', 'Unfortunately we will not be moving forward', 'talent@delta.com').status, 'Rejection');
});

test('marketing, receipts, job-alert digests and connection requests are filtered out', () => {
  assert.equal(c('Special offer: 50% off flights', 'limited time sale', 'deals@promo.com').status, 'Irrelevant');
  assert.equal(c('10 new jobs for you', 'jobs matching your profile', 'alerts@jobsite.com').status, 'Irrelevant');
  assert.equal(c('Ali wants to connect', 'invitation to connect on LinkedIn', 'invitations@linkedin.com').status, 'Irrelevant');
  assert.equal(c('Your meeting notes', 'Thanks for the meeting today', 'friend@gmail.com').status, 'Irrelevant');
  assert.equal(c('Booking confirmation', 'Your hotel reservation', 'no-reply@agoda.com').status, 'Irrelevant');
});

test('blocked senders never count even with hiring words', () => {
  assert.equal(isBlockedSender('Coursera <no-reply@coursera.org>'), true);
  assert.equal(c('Interview prep course', 'interview tips', 'Coursera <x@coursera.org>').status, 'Irrelevant');
});

test('company name comes from the sender display name or domain', () => {
  assert.equal(companyFromSender('"Acme Sdn Bhd Recruitment" <no-reply@x.com>'), 'Acme Sdn Bhd');
  assert.equal(companyFromSender('no-reply@zeta.com.my'), 'Zeta');
});

test('gmail query targets hiring steps and skips promotions', () => {
  const q = buildGmailQuery('2024/01/01', 'engineer');
  assert.match(q, /interview/);
  assert.match(q, /-category:promotions/);
  assert.match(q, /^\(engineer\)/);
  assert.doesNotMatch(q, /\bLinkedIn\b|\bresume\b/);
});
