/** Resolve API requests independently of the static frontend's base path. */
export function resolveApiUrl(path: string, backendUrl: string, hostname: string): string {
  if (!path.startsWith('/api/')) throw new Error('Invalid API route.');
  const base = backendUrl.trim().replace(/\/+$/, '');
  if (base) {
    const url = new URL(base);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) {
      throw new Error('The AI service address must be an HTTPS URL without credentials, a query, or a fragment.');
    }
    if (url.hostname === 'github.io' || url.hostname.endsWith('.github.io')) {
      throw new Error('GitHub Pages cannot host the AI service. Configure a separately hosted backend.');
    }
    return `${base}${path}`;
  }
  if (hostname === 'github.io' || hostname.endsWith('.github.io')) {
    throw new Error('AI features are unavailable on this site until an administrator connects a backend. Local document tools remain available.');
  }
  return path;
}

export async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  const url = resolveApiUrl(path, import.meta.env?.VITE_API_BASE_URL || '', globalThis.location?.hostname || '');
  const response = await fetch(url, init);
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The AI service did not return a valid response. Check the configured backend address.');
  }
  return response;
}

/**
 * Plain-language reason an AI step failed, for messages shown to the user.
 * The static site has no backend, and that case must not read as "try again".
 */
export function explainAiFailure(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (/AI features are unavailable|cannot host the AI service|AI service address/i.test(message)) {
    return 'The AI reader is not connected on this site, so scans and photos cannot be read automatically.';
  }
  return "The AI reader couldn't be reached.";
}
