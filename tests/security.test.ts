import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readBearerToken,
  createTokenGuard,
  createAccessGuard,
  createAiRateLimiter,
  decideAccess,
  canManageKeys,
  orderAiKeys,
  type GuardRequest,
} from '../src/server/aiGuard';
import { hasExposedAiKey } from '../src/lib/adminSecrets';

function fakeRes() {
  const r: any = { code: 200, body: undefined, headers: {} as Record<string, string> };
  r.status = (c: number) => { r.code = c; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.setHeader = (k: string, v: string) => { r.headers[k] = v; return r; };
  return r;
}

async function run(mw: any, req: GuardRequest) {
  const res = fakeRes();
  let passed = false;
  await mw(req, res, () => { passed = true; });
  return { res, passed };
}

test('bearer token reader ignores missing and junk values', () => {
  assert.equal(readBearerToken({}), null);
  assert.equal(readBearerToken({ authorization: 'Bearer undefined' }), null);
  assert.equal(readBearerToken({ authorization: 'Bearer null' }), null);
  assert.equal(readBearerToken({ authorization: 'Basic abc' }), null);
  assert.equal(readBearerToken({ authorization: 'Bearer abc.def' }), 'abc.def');
});

test('AI routes turn guests away instead of letting them through', async () => {
  const guard = createTokenGuard(async () => ({ uid: 'u1', email: 'a@b.com' }));
  const { res, passed } = await run(guard, { headers: {} });
  assert.equal(passed, false);
  assert.equal(res.code, 401);
});

test('an invalid token is rejected with 401', async () => {
  const guard = createTokenGuard(async () => { throw new Error('bad'); });
  const { res, passed } = await run(guard, { headers: { authorization: 'Bearer forged' } });
  assert.equal(passed, false);
  assert.equal(res.code, 401);
});

test('a valid token passes and attaches the user', async () => {
  const guard = createTokenGuard(async () => ({ uid: 'u1', email: 'a@b.com' }));
  const req: GuardRequest = { headers: { authorization: 'Bearer good' } };
  const { passed } = await run(guard, req);
  assert.equal(passed, true);
  assert.equal(req.user?.uid, 'u1');
});

const lists = (blocked: string[], whitelist: string[]) => ({
  isBlocked: async (e: string) => blocked.includes(e),
  isWhitelisted: async (e: string) => whitelist.includes(e),
});

test('access follows the app gate: owner, or whitelisted and not blocked', async () => {
  assert.equal(await decideAccess('arvin8786@gmail.com', lists([], [])), 'allowed');
  assert.equal(await decideAccess('Friend@Mail.com', lists([], ['friend@mail.com'])), 'allowed');
  assert.equal(await decideAccess('stranger@mail.com', lists([], [])), 'denied');
  assert.equal(await decideAccess('friend@mail.com', lists(['friend@mail.com'], ['friend@mail.com'])), 'denied');
  assert.equal(await decideAccess('', lists([], [])), 'denied');
});

test('if the lists cannot be read, a signed-in user is not locked out', async () => {
  const broken = { isBlocked: async () => { throw new Error('PERMISSION_DENIED'); }, isWhitelisted: async () => true };
  assert.equal(await decideAccess('friend@mail.com', broken), 'unknown');
  const guard = createAccessGuard(broken);
  const { passed } = await run(guard, { headers: {}, user: { uid: 'u', email: 'friend@mail.com' } });
  assert.equal(passed, true);
});

test('access guard returns 403 for users outside the whitelist', async () => {
  const guard = createAccessGuard(lists([], []));
  const { res, passed } = await run(guard, { headers: {}, user: { uid: 'u', email: 'stranger@mail.com' } });
  assert.equal(passed, false);
  assert.equal(res.code, 403);
});

test('rate limiter caps each user and the whole server per minute', async () => {
  let t = 0;
  const limiter = createAiRateLimiter({ perUser: 2, global: 3, windowMs: 60_000, now: () => t });
  const user = (uid: string): GuardRequest => ({ headers: {}, user: { uid } });
  assert.equal((await run(limiter, user('a'))).passed, true);
  assert.equal((await run(limiter, user('a'))).passed, true);
  const third = await run(limiter, user('a'));
  assert.equal(third.passed, false);
  assert.equal(third.res.code, 429);
  assert.ok(Number(third.res.headers['Retry-After']) > 0);
  assert.equal((await run(limiter, user('b'))).passed, true);
  assert.equal((await run(limiter, user('c'))).passed, false, 'global cap reached');
  t = 61_000;
  assert.equal((await run(limiter, user('a'))).passed, true, 'window resets');
});

test('only the owner or an owner/moderator role can refresh keys', () => {
  assert.equal(canManageKeys('arvin8786@gmail.com', undefined), true);
  assert.equal(canManageKeys('x@y.com', 'moderator'), true);
  assert.equal(canManageKeys('x@y.com', 'owner'), true);
  assert.equal(canManageKeys('x@y.com', 'user'), false);
  assert.equal(canManageKeys('x@y.com', undefined), false);
});

test('the private key comes first, then the old readable one, then env and rotation keys', () => {
  const valid = (k: string) => k.startsWith('AIza');
  assert.deepEqual(
    orderAiKeys({ primary: 'AIzaP', legacyConfigKey: 'AIzaL', envKey: 'AIzaE', rotation: ['AIzaR', 'AIzaP', 'junk'], isValid: valid }),
    ['AIzaP', 'AIzaL', 'AIzaE', 'AIzaR'],
  );
  assert.deepEqual(
    orderAiKeys({ primary: 'AIzaP', envKey: 'AIzaE', isValid: valid, isBlocked: k => k === 'AIzaP' }),
    ['AIzaE'],
  );
});

test('admin settings flag a key left in the readable config', () => {
  assert.equal(hasExposedAiKey({ geminiApiKey: 'AIzaSomething' }), true);
  assert.equal(hasExposedAiKey({ geminiApiKey: '' }), false);
  assert.equal(hasExposedAiKey({}), false);
  assert.equal(hasExposedAiKey(null), false);
});
