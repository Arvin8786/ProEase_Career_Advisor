/** Sign-in failures where the popup cannot work, so a full-page redirect is the next thing to try. */
const REDIRECT_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported',
]);

export function shouldFallBackToRedirect(code: string | undefined): boolean {
  return !!code && REDIRECT_FALLBACK_CODES.has(code);
}

/** Codes that only mean "the person closed the window", which is not an error to show. */
export function isSilentSignInCode(code: string | undefined): boolean {
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'auth/user-cancelled';
}

/** A message the person can act on, instead of one catch-all line. */
export function describeSignInError(code: string | undefined, host = ''): string {
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google sign-in is not enabled for ${host || 'this address'}. Ask the administrator to add it under Firebase Authentication > Settings > Authorized domains.`;
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Could not reach Google. Check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is turned off for this app. Ask the administrator to enable it in Firebase Authentication.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This Google account has been disabled for this app. Contact the administrator.';
    case 'auth/web-storage-unsupported':
    case 'auth/operation-not-supported-in-this-environment':
      return 'This browser is blocking storage that sign-in needs. Turn off private browsing or cookie blocking for this site, or open it in Chrome or Safari.';
    case 'auth/account-exists-with-different-credential':
      return 'This email is already registered with a different sign-in method. Use the method you signed up with.';
    default:
      return `Unable to sign in with Google${code ? ` (${code})` : ''}. Check your connection and try again.`;
  }
}
