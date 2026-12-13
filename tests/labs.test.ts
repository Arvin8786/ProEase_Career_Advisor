import assert from 'node:assert/strict';
import test from 'node:test';
import { getLabsPortalUrl, describeRequestStatus, requestReference } from '../src/lib/labs';

test('ProEase Labs link is used only when it is a plain https address', () => {
  assert.equal(getLabsPortalUrl(null), null);
  assert.equal(getLabsPortalUrl({}), null);
  assert.equal(getLabsPortalUrl({ labsPortalUrl: 'http://labs.example.com' }), null);
  assert.equal(getLabsPortalUrl({ labsPortalUrl: 'javascript:alert(1)' }), null);
  assert.equal(getLabsPortalUrl({ labsPortalUrl: 'https://user:pass@labs.example.com' }), null);
  assert.ok(getLabsPortalUrl({ labsPortalUrl: ' https://labs.example.com/request ' })?.startsWith('https://labs.example.com/request'));
});

test('request status shows review state only, with no payment wording', () => {
  assert.equal(describeRequestStatus({ status: 'approved' } as any).label, 'Approved');
  assert.equal(describeRequestStatus({ status: 'rejected' } as any).label, 'Not approved');
  assert.equal(describeRequestStatus({ status: 'pending_approval', paymentStatus: 'paid' } as any).label, 'Awaiting review');
});

test('request reference falls back to the document id', () => {
  assert.equal(requestReference({ id: 'abc', transactionId: 'REQ-20261213-0001' } as any), 'REQ-20261213-0001');
  assert.equal(requestReference({ id: 'abc' } as any), 'abc');
});
