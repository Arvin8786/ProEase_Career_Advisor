import assert from 'node:assert/strict';
import test from 'node:test';
import { navGroups } from '../src/lib/navigation';

test('every signed-in page has exactly one sidebar entry with the page name', () => {
  const items = navGroups(false).flatMap(g => g.items);
  assert.deepEqual(items.map(i => i.id), ['overview', 'documents', 'interview', 'career', 'profile']);
  assert.deepEqual(items.map(i => i.label), ['Overview', 'Documents', 'Interview practice', 'Career vault', 'Profile']);
});

test('the admin entry appears only for administrators', () => {
  assert.equal(navGroups(false).flatMap(g => g.items).some(i => i.id === 'admin'), false);
  assert.equal(navGroups(true).flatMap(g => g.items).some(i => i.id === 'admin'), true);
});
