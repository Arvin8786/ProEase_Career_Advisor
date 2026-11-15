import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveApiUrl, fetchApi } from '../src/lib/api';

test('full-stack deployments retain same-origin API routes', () => {
  assert.equal(resolveApiUrl('/api/secure/chat', '', 'localhost'), '/api/secure/chat');
  assert.equal(resolveApiUrl('/api/secure/chat', '', 'app.example.com'), '/api/secure/chat');
});

test('Pages reports a missing backend instead of requesting a nonexistent route', () => {
  assert.throws(() => resolveApiUrl('/api/secure/chat', '', 'arvin8786.github.io'), /administrator connects a backend/);
});

test('configured backend is used without duplicating slashes', () => {
  assert.equal(resolveApiUrl('/api/secure/resume', 'https://backend.example.com/', 'arvin8786.github.io'), 'https://backend.example.com/api/secure/resume');
});

test('static Pages URLs cannot be configured as backends', () => {
  assert.throws(() => resolveApiUrl('/api/ai/proxy', 'https://arvin8786.github.io/ProEase_Career_Advisor/', 'localhost'), /cannot host the AI service/);
});

test('credentials cannot be sent to an insecure remote backend', () => {
  for (const base of ['http://backend.example.com', 'https://user:password@backend.example.com', 'https://backend.example.com?key=secret']) {
    assert.throws(() => resolveApiUrl('/api/ai/proxy', base, 'localhost'), /HTTPS URL without credentials/);
  }
  assert.equal(resolveApiUrl('/api/ai/proxy', 'http://127.0.0.1:3000', 'localhost'), 'http://127.0.0.1:3000/api/ai/proxy');
});

test('only application API paths are accepted', () => {
  assert.throws(() => resolveApiUrl('//untrusted.example.com', '', 'localhost'), /Invalid API route/);
});

test('HTML fallbacks are reported as a backend configuration problem', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>Not found</html>', {headers: {'content-type':'text/html'}});
  try {
    await assert.rejects(fetchApi('/api/secure/chat'), /configured backend address/);
  } finally {
    globalThis.fetch = original;
  }
});

test('JSON error responses remain available to callers', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({error:'Quota exceeded'}), {status:429, headers:{'content-type':'application/json'}});
  try {
    const response = await fetchApi('/api/secure/chat');
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {error:'Quota exceeded'});
  } finally {
    globalThis.fetch = original;
  }
});
