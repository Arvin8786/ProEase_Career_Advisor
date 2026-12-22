import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Save, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { bytesToDataUrl, dataUrlToBytes } from '@/lib/pdfExport';
import { buildProfileFieldValues, PROFILE_FIELD_LABELS, YES_NO_KEYS } from '@/lib/formFieldMatching';
import { buildTableData } from '@/lib/cellFill';
import { fillDocx, type DocxGap } from '@/lib/docxFill';
import { saveFormAnswers } from '@/lib/formMemory';
import { updateUploadedDoc } from '@/lib/uploadedDocsStorage';
import type { UploadedDocument } from '@/types';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  document: UploadedDocument | null;
  profile: any;
  autoFill?: boolean;
  /** False for a file that is not in the vault yet; it can still be downloaded. */
  canSave?: boolean;
  onSaveSuccess?: (doc: UploadedDocument) => void;
}

/** Shows a Word form and fills it in place, so the download keeps the original layout. */
export function WordDocumentViewer({ isOpen, onClose, document: docItem, profile, autoFill, canSave = true, onSaveSuccess }: Props) {
  const original = useRef<Uint8Array | null>(null);
  const current = useRef<Uint8Array | null>(null);
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [gaps, setGaps] = useState<DocxGap[]>([]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const savedAnswers = useRef<Record<string, string>>({});
  const autoDone = useRef<string | null>(null);

  const render = async (bytes: Uint8Array) => {
    const mammoth = (await import('mammoth')).default;
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const result = await mammoth.convertToHtml({ arrayBuffer: buf });
    // Links in the file keep only web and mail addresses.
    setHtml(result.value.replace(/\shref="(?!https?:|mailto:)[^"]*"/gi, ''));
  };

  useEffect(() => {
    if (!isOpen || !docItem) return;
    let cancelled = false;
    setReady(false); setError(''); setMessage(''); setGaps([]); setHtml('');
    (async () => {
      try {
        const bytes = dataUrlToBytes(docItem.fileData);
        if (!bytes.length) throw new Error('empty');
        original.current = bytes;
        current.current = bytes;
        await render(bytes);
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled) setError("This Word file couldn't be opened. It may be too large to sync to this device, or saved in the old .doc format.");
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, docItem?.id]);

  const fill = async (answers: Record<string, string> = {}) => {
    if (!original.current) return;
    setBusy(true);
    try {
      const withAnswers = { ...(profile || {}), formAnswers: { ...(profile?.formAnswers || {}), ...savedAnswers.current, ...answers } };
      const values = buildProfileFieldValues(withAnswers, { today: new Date(), companyOverride: docItem?.companyName });
      // Always fill from the original, so filling twice never doubles an answer.
      const result = await fillDocx(original.current, values, buildTableData(withAnswers));
      current.current = result.bytes;
      await render(result.bytes);
      setGaps(result.gaps);
      setMessage(result.fills.length
        ? `Filled ${result.fills.length} ${result.fills.length === 1 ? 'answer' : 'answers'} in the Word form. Check them, then download or save.`
        : "I couldn't find blanks in this Word form that match your profile.");
    } catch {
      setMessage("This Word form couldn't be filled. You can still download the original.");
    } finally { setBusy(false); }
  };

  /** Saves the answers typed for unfilled blanks to the profile, so later forms get them too. */
  const saveAnswers = async () => {
    const entries = Object.fromEntries(Object.entries(typed).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
    if (!Object.keys(entries).length) return;
    savedAnswers.current = { ...savedAnswers.current, ...entries };
    if (profile?.uid) void saveFormAnswers(profile, entries).catch(() => {});
    setTyped({});
    await fill(entries);
  };

  useEffect(() => {
    if (!autoFill || !ready || !docItem || autoDone.current === docItem.id) return;
    autoDone.current = docItem.id;
    void fill();
  }, [autoFill, ready, docItem?.id]);

  const outName = () => (docItem?.fileName || 'form').replace(/\.[^/.]+$/, '') + '.docx';

  const download = () => {
    if (!current.current) return;
    const url = URL.createObjectURL(new Blob([current.current as BlobPart], { type: DOCX_MIME }));
    const a = window.document.createElement('a');
    a.href = url; a.download = outName(); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const save = async () => {
    if (!current.current || !docItem || !profile?.uid) return;
    setBusy(true);
    try {
      const bytes = current.current;
      const updated = await updateUploadedDoc(profile.uid, docItem.id, {
        fileData: bytesToDataUrl(bytes, DOCX_MIME), fileType: DOCX_MIME, fileName: outName(), fileSize: bytes.length,
        notes: docItem.notes || 'Filled in from my profile.',
      });
      original.current = bytes;
      setMessage('Saved. The filled Word form is stored in your vault.');
      onSaveSuccess?.(updated);
    } catch {
      setMessage("Couldn't save the Word form. Try downloading it instead.");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-4xl flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{docItem?.title || docItem?.fileName}</DialogTitle>
          <DialogDescription>Answers go into the Word file itself, so the download keeps the form's own layout. Text already in the form is never replaced.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => fill()} disabled={!ready || busy}><Wand2 className="mr-2 h-4 w-4" />Fill from my profile</Button>
          <Button variant="outline" onClick={download} disabled={!ready}><Download className="mr-2 h-4 w-4" />Download .docx</Button>
          {canSave && (
            <Button variant="outline" onClick={save} disabled={!ready || busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save changes
            </Button>
          )}
        </div>
        {gaps.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="word-gaps">
            <p className="mb-2 text-sm font-medium text-slate-800">Answer these once and I'll fill them here and on your next forms.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {gaps.map(g => (
                <label key={g.key} className="flex flex-col gap-1 text-xs text-slate-600">
                  {PROFILE_FIELD_LABELS[g.key]}
                  {YES_NO_KEYS.includes(g.key) ? (
                    <select className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900" value={typed[g.key] || ''} onChange={e => setTyped(t => ({ ...t, [g.key]: e.target.value }))}>
                      <option value="">Choose</option><option>Yes</option><option>No</option>
                    </select>
                  ) : (
                    <input className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900" value={typed[g.key] || ''} onChange={e => setTyped(t => ({ ...t, [g.key]: e.target.value }))} />
                  )}
                </label>
              ))}
            </div>
            <Button className="mt-3" size="sm" onClick={saveAnswers} disabled={!Object.values(typed).some(v => v.trim())}>Save answers and fill</Button>
          </div>
        )}
        {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {!ready && !error && <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />Opening Word form...</p>}
        {ready && (
          <div className="word-preview min-h-0 flex-1 overflow-auto rounded-lg border border-slate-300 bg-white p-6 text-sm text-slate-900 [&_p]:my-1.5 [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1"
            data-testid="word-surface" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </DialogContent>
    </Dialog>
  );
}
