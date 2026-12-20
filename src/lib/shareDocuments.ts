/**
 * Shares one or many stored documents to WhatsApp or email.
 *
 * Browsers can only attach real files through the system share sheet
 * (navigator.share with files), which lists WhatsApp and the mail apps on
 * phones and many tablets. Where that is unavailable (most desktops) the
 * files are downloaded and the WhatsApp or email draft opens with the
 * details, so the person can attach them in one step.
 */

export interface ShareableDoc {
  id: string;
  title: string;
  fileName: string;
  fileType?: string;
  fileData: string;
  category?: string;
  companyName?: string;
  issueDate?: string;
}

export type SharePlatform = 'whatsapp' | 'email';

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',');
  const mime = head.match(/:(.*?);/)?.[1] || 'application/octet-stream';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Gives every file a distinct name so two "payslip.pdf" files don't clash. */
export function uniqueFileNames(docs: Array<Pick<ShareableDoc, 'fileName' | 'title'>>): string[] {
  const seen = new Map<string, number>();
  return docs.map(d => {
    const name = (d.fileName || `${d.title || 'document'}.pdf`).replace(/[\\/:*?"<>|]+/g, '_');
    const n = (seen.get(name.toLowerCase()) || 0) + 1;
    seen.set(name.toLowerCase(), n);
    if (n === 1) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  });
}

function lineFor(d: ShareableDoc, labels: Record<string, string>): string {
  const extra = [d.category && labels[d.category], d.companyName, d.issueDate].filter(Boolean).join(' · ');
  return `• ${d.title}${extra ? ` (${extra})` : ''}`;
}

export function buildShareText(docs: ShareableDoc[], labels: Record<string, string> = {}): string {
  if (docs.length === 1) {
    const d = docs[0];
    const extra = [d.category && labels[d.category], d.companyName, d.issueDate].filter(Boolean).join(' · ');
    return `${d.title}${extra ? `\n${extra}` : ''}`;
  }
  return `${docs.length} documents:\n${docs.map(d => lineFor(d, labels)).join('\n')}`;
}

export function buildWhatsAppUrl(docs: ShareableDoc[], labels: Record<string, string> = {}, attachNote = false): string {
  const note = attachNote ? '\n\n(Files attached separately.)' : '';
  return `https://wa.me/?text=${encodeURIComponent(buildShareText(docs, labels) + note)}`;
}

/** mailto links over about 1,800 characters are dropped by some mail apps, so the list is trimmed. */
export function buildMailtoUrl(docs: ShareableDoc[], labels: Record<string, string> = {}, attachNote = false): string {
  const subject = docs.length === 1 ? docs[0].title : `${docs.length} career documents`;
  const intro = 'Hello,\n\nPlease find my documents' + (attachNote ? ' attached' : ' below') + ':\n\n';
  let list = buildShareText(docs, labels);
  const make = () => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${intro}${list}\n\nKind regards`)}`;
  let url = make();
  while (url.length > 1800 && list.includes('\n')) {
    list = list.slice(0, list.lastIndexOf('\n'));
    url = make();
  }
  return url;
}

export type ShareOutcome =
  | { kind: 'shared' }
  | { kind: 'cancelled' }
  | { kind: 'downloaded'; count: number }
  | { kind: 'error'; message: string };

export async function shareDocuments(
  docs: ShareableDoc[],
  platform: SharePlatform,
  labels: Record<string, string> = {},
  env: { nav?: any; win?: any; doc?: Document } = {},
): Promise<ShareOutcome> {
  if (!docs.length) return { kind: 'error', message: 'Select at least one document to share.' };
  const nav = env.nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const names = uniqueFileNames(docs);
  let files: File[];
  try {
    files = docs.map((d, i) => {
      const blob = dataUrlToBlob(d.fileData);
      return new File([blob], names[i], { type: d.fileType || blob.type });
    });
  } catch {
    return { kind: 'error', message: 'One of the files could not be read. Open it in the vault and try again.' };
  }

  if (nav?.share && nav?.canShare?.({ files })) {
    try {
      await nav.share({ files, title: docs.length === 1 ? docs[0].title : `${docs.length} documents`, text: buildShareText(docs, labels) });
      return { kind: 'shared' };
    } catch (err: any) {
      if (err?.name === 'AbortError') return { kind: 'cancelled' };
      // Fall through to download plus draft.
    }
  }

  const doc = env.doc ?? document;
  files.forEach((file, i) => {
    const url = URL.createObjectURL(file);
    const a = doc.createElement('a');
    a.href = url;
    a.download = names[i];
    doc.body.appendChild(a);
    a.click();
    doc.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  const win = env.win ?? window;
  if (platform === 'whatsapp') win.open(buildWhatsAppUrl(docs, labels, true), '_blank', 'noopener,noreferrer');
  else win.location.href = buildMailtoUrl(docs, labels, true);
  return { kind: 'downloaded', count: files.length };
}

export function describeOutcome(o: ShareOutcome, platform: SharePlatform): string {
  const app = platform === 'whatsapp' ? 'WhatsApp' : 'your email';
  if (o.kind === 'downloaded') return `${o.count} file${o.count === 1 ? '' : 's'} downloaded. Attach ${o.count === 1 ? 'it' : 'them'} in ${app}, which just opened.`;
  if (o.kind === 'error') return o.message;
  return '';
}
