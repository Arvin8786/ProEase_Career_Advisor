/**
 * Request guards for the AI routes (/api/secure/* and /api/ai/*).
 *
 * Every AI call costs money on the owner's Gemini key, so these routes now
 * require a real signed-in user who is allowed into the app. Guests are no
 * longer let through. The pieces are written as plain functions with their
 * dependencies passed in, so they can be tested without Firebase or Express.
 */

export const OWNER_EMAIL = 'arvin8786@gmail.com';

export interface GuardRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: GuardUser;
}

export interface GuardResponse {
  status(code: number): GuardResponse;
  json(body: unknown): unknown;
  setHeader?(name: string, value: string): unknown;
}

export type GuardNext = () => void;

export interface GuardUser {
  uid: string;
  email?: string;
  [key: string]: unknown;
}

/** Reads a bearer token from the Authorization header. Returns null if missing or junk. */
export function readBearerToken(headers: GuardRequest['headers']): string | null {
  const raw = headers['authorization'] ?? headers['Authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || typeof value !== 'string' || !value.startsWith('Bearer ')) return null;
  const token = value.slice('Bearer '.length).trim();
  if (!token || token === 'undefined' || token === 'null') return null;
  return token;
}

/**
 * Builds middleware that rejects requests without a valid Firebase ID token.
 * `verify` is admin.auth().verifyIdToken in production.
 */
export function createTokenGuard(verify: (token: string) => Promise<GuardUser>) {
  return async (req: GuardRequest, res: GuardResponse, next: GuardNext) => {
    const token = readBearerToken(req.headers);
    if (!token) {
      res.status(401).json({ error: 'Please sign in to use the AI tools.' });
      return;
    }
    try {
      req.user = await verify(token);
    } catch {
      res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      return;
    }
    next();
  };
}

export type AccessDecision = 'allowed' | 'denied' | 'unknown';

export interface AccessLookup {
  /** True if the email is on the blocked list. */
  isBlocked(email: string): Promise<boolean>;
  /** True if the email is on the whitelist. */
  isWhitelisted(email: string): Promise<boolean>;
}

/**
 * Decides whether a signed-in user may use the AI tools. Mirrors the app's own
 * gate: the owner always, anyone else only if whitelisted and not blocked.
 * If the server can't read the lists (for example it lacks Firestore roles),
 * the answer is 'unknown' and the caller lets the signed-in user through, so a
 * missing permission never takes the live app down.
 */
export async function decideAccess(email: string | undefined, lookup: AccessLookup): Promise<AccessDecision> {
  const normalised = (email || '').toLowerCase().trim();
  if (!normalised) return 'denied';
  try {
    if (await lookup.isBlocked(normalised)) return 'denied';
    if (normalised === OWNER_EMAIL) return 'allowed';
    return (await lookup.isWhitelisted(normalised)) ? 'allowed' : 'denied';
  } catch {
    return 'unknown';
  }
}

/** Middleware that applies decideAccess with a short cache per email. */
export function createAccessGuard(lookup: AccessLookup, options: { ttlMs?: number; now?: () => number } = {}) {
  const ttlMs = options.ttlMs ?? 5 * 60 * 1000;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { decision: AccessDecision; at: number }>();

  return async (req: GuardRequest, res: GuardResponse, next: GuardNext) => {
    const email = (req.user?.email || '').toLowerCase().trim();
    const cached = cache.get(email);
    let decision: AccessDecision;
    if (cached && now() - cached.at < ttlMs) {
      decision = cached.decision;
    } else {
      decision = await decideAccess(email, lookup);
      if (decision !== 'unknown') cache.set(email, { decision, at: now() });
    }
    if (decision === 'denied') {
      res.status(403).json({ error: 'Your account does not have access to the AI tools.' });
      return;
    }
    next();
  };
}

/**
 * Simple in-memory limiter: a cap per user per minute and a cap for the whole
 * server per minute, so one account or a burst can't run up the AI bill.
 */
export function createAiRateLimiter(options: { perUser?: number; global?: number; windowMs?: number; now?: () => number } = {}) {
  const perUser = options.perUser ?? 30;
  const globalCap = options.global ?? 300;
  const windowMs = options.windowMs ?? 60 * 1000;
  const now = options.now ?? Date.now;
  let windowStart = now();
  let globalCount = 0;
  const counts = new Map<string, number>();

  return (req: GuardRequest, res: GuardResponse, next: GuardNext) => {
    const t = now();
    if (t - windowStart >= windowMs) {
      windowStart = t;
      globalCount = 0;
      counts.clear();
    }
    const key = req.user?.uid || 'anonymous';
    const userCount = (counts.get(key) || 0) + 1;
    if (userCount > perUser || globalCount + 1 > globalCap) {
      const retryAfter = Math.max(1, Math.ceil((windowMs - (t - windowStart)) / 1000));
      res.setHeader?.('Retry-After', String(retryAfter));
      res.status(429).json({ error: 'Too many AI requests right now. Please wait a minute and try again.' });
      return;
    }
    counts.set(key, userCount);
    globalCount += 1;
    next();
  };
}

/** Who may force a key refresh: the owner, or an account whose role is owner or moderator. */
export function canManageKeys(email: string | undefined, role: unknown): boolean {
  if ((email || '').toLowerCase().trim() === OWNER_EMAIL) return true;
  return role === 'owner' || role === 'moderator';
}

/**
 * Orders the Gemini keys the server should try. The private store
 * (api_keys/primary) comes first, then a key still left in the old readable
 * admin_config field, then the environment key, then any other rotation keys.
 */
export function orderAiKeys(input: {
  primary?: string | null;
  legacyConfigKey?: string | null;
  envKey?: string | null;
  rotation?: Array<string | null | undefined>;
  isValid: (key: string) => boolean;
  isBlocked?: (key: string) => boolean;
}): string[] {
  const out: string[] = [];
  const add = (k: string | null | undefined) => {
    if (!k || typeof k !== 'string') return;
    const key = k.trim();
    if (!key || !input.isValid(key) || input.isBlocked?.(key) || out.includes(key)) return;
    out.push(key);
  };
  add(input.primary);
  add(input.legacyConfigKey);
  add(input.envKey);
  (input.rotation || []).forEach(add);
  return out;
}
