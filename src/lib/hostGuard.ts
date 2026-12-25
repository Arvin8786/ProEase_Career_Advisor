const OFFICIAL_APP_ID = 'sxtb2z2d7q326b3mv3hns7-795029610763';
const PAGES_HOST = 'arvin8786.github.io';
const RENDER_HOST = 'proease-career-advisor.onrender.com';
const PAGES_PATH = '/ProEase_Career_Advisor';

/** True for the official app, the official GitHub Pages site and local development. */
export function isAuthorizedHost(hostname: string, pathname: string): boolean {
  const host = (hostname || '').toLowerCase();
  if (['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) return true;
  if (host.includes(OFFICIAL_APP_ID)) return true;
  if (host === RENDER_HOST) return true;
  // "/ProEase_Career_Advisor" without the trailing slash is the same site.
  return host === PAGES_HOST && (pathname === PAGES_PATH || pathname.startsWith(`${PAGES_PATH}/`));
}
