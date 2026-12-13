import type { AdminConfig, DocumentRequest } from '@/types';

/** Name used wherever the app points people to ProEase Labs for business matters. */
export const LABS_NAME = 'ProEase Labs';

/**
 * Returns the ProEase Labs portal address an administrator saved in settings,
 * or null when none is set or the value is not a plain https address.
 * Quotes, invoices and payments live in ProEase Labs, never in this app.
 */
export function getLabsPortalUrl(config?: Pick<AdminConfig, 'labsPortalUrl'> | null): string | null {
  const raw = config?.labsPortalUrl?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export type RequestTone = 'review' | 'approved' | 'rejected';

/** Plain-language status for a document request, ignoring any older payment fields. */
export function describeRequestStatus(req: Pick<DocumentRequest, 'status'>): { label: string; tone: RequestTone } {
  if (req.status === 'approved') return { label: 'Approved', tone: 'approved' };
  if (req.status === 'rejected') return { label: 'Not approved', tone: 'rejected' };
  return { label: 'Awaiting review', tone: 'review' };
}

/** The reference a user quotes to ProEase Labs. Older requests keep their original ID. */
export function requestReference(req: Pick<DocumentRequest, 'transactionId' | 'id'>): string {
  return req.transactionId || req.id;
}
