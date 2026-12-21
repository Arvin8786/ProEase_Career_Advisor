import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Save, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { bytesToDataUrl, dataUrlToBytes } from '@/lib/pdfExport';
import { buildProfileFieldValues, PROFILE_FIELD_LABELS, YES_NO_KEYS } from '@/lib/formFieldMatching';
import { updateLocalProfileField } from '@/lib/profileStorage';
import type { SheetGap } from '@/lib/spreadsheet';
import { applySheetFills, describeSheetFills, loadWorkbook, planSheetFills, sheetToView, sheetViewToHtml, workbookToBytes } from '@/lib/spreadsheet';
import { updateUploadedDoc } from '@/lib/uploadedDocsStorage';
import type { UploadedDocument } from '@/types';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** True for Excel and CSV uploads, which open here instead of in the PDF editor. */
export function isSpreadsheetDoc(doc: Pick<UploadedDocument, 'fileName' | 'fileType'> | null | undefined): boolean {
  if (!doc) return false;
  return /\.(xlsx|xlsm|xls|csv)$/i.test(doc.fileName || '') || /spreadsheet|ms-excel|csv/i.test(doc.fileType || '');
}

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

/** Shows an uploaded spreadsheet the way it looks in Excel and fills it in place. */
export function SpreadsheetViewer({ isOpen, onClose, document: docItem, profile, autoFill, canSave = true, onSaveSuccess }: Props) {
  const wbRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [active, setActive] = useState('');
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const autoDone = useRef<string | null>(null);
  const [gaps, setGaps] = useState<SheetGap[]>([]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const savedAnswers = useRef<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen || !docItem) return;
    let cancelled = false;
    setReady(false); setError(''); setMessage(''); setFilled(new Set()); wbRef.current = null;
    (async () => {
      try {
        const wb = await loadWorkbook(dataUrlToBytes(docItem.fileData), docItem.fileName);
        if (cancelled) return;
        wbRef.current = wb;
        const names = wb.worksheets.map((w: any) => w.name as string);
        setSheetNames(names); setActive(names[0] || ''); setReady(true);
      } catch (e: any) {
        if (!cancelled) setError("This spreadsheet couldn't be opened. You can still download the original.");
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, docItem?.id]);

  const fill = () => {
    const wb = wbRef.current;
    if (!wb) return;
    const withAnswers = { ...(profile || {}), formAnswers: { ...(profile?.formAnswers || {}), ...savedAnswers.current } };
    const values = buildProfileFieldValues(withAnswers, { today: new Date(), companyOverride: docItem?.companyName });
    const referees = (profile?.references || []).filter((r: any) => r?.isVisible !== false);
    const found: SheetGap[] = [];
    const fills = planSheetFills(wb, values, referees, found);
    applySheetFills(wb, fills);
    setFilled(prev => new Set([...prev, ...fills.map(f => f.address)]));
    setVersion(v => v + 1);
    setMessage(describeSheetFills(fills));
    setGaps(found.filter((g, i) => found.findIndex(x => x.key === g.key) === i));
    const first = fills[0]?.sheet;
    if (first) setActive(first);
  };

  /** Saves the answers typed for unfilled boxes to the profile, so every later form gets them too. */
  const saveAnswers = async () => {
    const entries = Object.entries(typed).filter(([, v]) => v.trim());
    if (!entries.length) return;
    savedAnswers.current = { ...savedAnswers.current, ...Object.fromEntries(entries.map(([k, v]) => [k, v.trim()])) };
    if (profile?.uid) {
      // Saved in the background; the form is filled from the answers either way.
      void Promise.resolve(updateLocalProfileField(profile.uid, { formAnswers: { ...(profile.formAnswers || {}), ...savedAnswers.current }, updatedAt: new Date() } as any)).catch(() => {});
    }
    setTyped({});
    fill();
  };

  useEffect(() => {
    if (!autoFill || !ready || !docItem || autoDone.current === docItem.id) return;
    autoDone.current = docItem.id;
    fill();
  }, [autoFill, ready, docItem?.id]);

  const html = useMemo(() => {
    const ws = wbRef.current?.getWorksheet(active);
    if (!ws) return '';
    return sheetViewToHtml(sheetToView(ws), filled, true);
  }, [active, ready, version, filled]);

  /** Drag a column or row edge to change its size; the new size is written into the workbook. */
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const grip = e.target as HTMLElement;
    const kind = grip.dataset?.grip;
    const ws = wbRef.current?.getWorksheet(active);
    const table = (e.currentTarget.querySelector('table') as HTMLTableElement | null);
    if (!kind || !ws || !table) return;
    e.preventDefault();
    const index = Number(grip.dataset.index);
    const isCol = kind === 'col';
    const colEl = isCol ? (table.querySelectorAll('col')[index] as HTMLElement) : null;
    const rowEl = !isCol ? (table.querySelector(`tr[data-r="${index}"]`) as HTMLElement) : null;
    const start = isCol ? e.clientX : e.clientY;
    const startSize = isCol ? colEl!.getBoundingClientRect().width : rowEl!.getBoundingClientRect().height;
    const startTable = table.getBoundingClientRect().width;
    let size = startSize;
    const move = (ev: PointerEvent) => {
      size = Math.max(isCol ? 24 : 14, Math.round(startSize + (isCol ? ev.clientX : ev.clientY) - start));
      if (isCol) { colEl!.style.width = `${size}px`; table.style.width = `${startTable + size - startSize}px`; }
      else rowEl!.style.height = `${size}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (isCol) ws.getColumn(index).width = Math.max(1, (size - 5) / 7);
      else ws.getRow(index).height = size / 1.333;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Typing in a cell writes straight into the workbook, so Download and Save include it. */
  const commitEdit = (e: React.FocusEvent<HTMLDivElement>) => {
    const td = (e.target as HTMLElement).closest?.('td[data-cell]') as HTMLElement | null;
    const ws = wbRef.current?.getWorksheet(active);
    if (!td || !ws) return;
    const cell = ws.getCell(td.dataset.cell!);
    const text = (td.textContent || '').replace(/\u00a0/g, ' ').trim();
    const before = typeof cell.value === 'object' && cell.value !== null ? '' : String(cell.value ?? '');
    if (text === before.trim()) return;
    cell.value = text === '' ? null : (typeof cell.value === 'number' && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text);
  };

  const outName = () => (docItem?.fileName || 'spreadsheet').replace(/\.[^/.]+$/, '') + '.xlsx';

  const download = async () => {
    if (!wbRef.current) return;
    const bytes = await workbookToBytes(wbRef.current);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }));
    const a = window.document.createElement('a');
    a.href = url; a.download = outName(); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const save = async () => {
    if (!wbRef.current || !docItem || !profile?.uid) return;
    setBusy(true);
    try {
      const bytes = await workbookToBytes(wbRef.current);
      const updated = await updateUploadedDoc(profile.uid, docItem.id, {
        fileData: bytesToDataUrl(bytes, XLSX_MIME), fileType: XLSX_MIME, fileName: outName(), fileSize: bytes.length,
        notes: docItem.notes || 'Filled in from my profile.',
      });
      setMessage('Saved. The filled spreadsheet is stored in your vault.');
      onSaveSuccess?.(updated);
    } catch {
      setMessage("Couldn't save the spreadsheet. Try downloading it instead.");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-6xl flex-col gap-3 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{docItem?.title || docItem?.fileName}</DialogTitle>
          <DialogDescription>Filled cells are highlighted. Click any cell to type in it, and drag a column or row edge to resize it. Auto-fill never overwrites a cell that already has text.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={fill} disabled={!ready}><Wand2 className="mr-2 h-4 w-4" />Fill from my profile</Button>
          <Button variant="outline" onClick={download} disabled={!ready}><Download className="mr-2 h-4 w-4" />Download .xlsx</Button>
          {canSave && (
            <Button variant="outline" onClick={save} disabled={!ready || busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save changes
            </Button>
          )}
        </div>
        {gaps.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="sheet-gaps">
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
        {!ready && !error && <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />Opening spreadsheet...</p>}
        {ready && (
          <>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-300 bg-white" data-testid="sheet-surface"
              onBlur={commitEdit}
              onPointerDown={startResize}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && (e.target as HTMLElement).dataset?.cell) { e.preventDefault(); (e.target as HTMLElement).blur(); } }}
              dangerouslySetInnerHTML={{ __html: html }} />
            {sheetNames.length > 1 && (
              <Segmented label="Sheets" items={sheetNames.map(n => ({ id: n, label: n }))} value={active} onChange={setActive} />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
