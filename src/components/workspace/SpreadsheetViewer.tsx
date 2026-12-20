import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Save, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { bytesToDataUrl, dataUrlToBytes } from '@/lib/pdfExport';
import { buildProfileFieldValues } from '@/lib/formFieldMatching';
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
    const values = buildProfileFieldValues(profile, { today: new Date(), companyOverride: docItem?.companyName });
    const referees = (profile?.references || []).filter((r: any) => r?.isVisible !== false);
    const fills = planSheetFills(wb, values, referees);
    applySheetFills(wb, fills);
    setFilled(prev => new Set([...prev, ...fills.map(f => f.address)]));
    setVersion(v => v + 1);
    setMessage(describeSheetFills(fills));
    const first = fills[0]?.sheet;
    if (first) setActive(first);
  };

  useEffect(() => {
    if (!autoFill || !ready || !docItem || autoDone.current === docItem.id) return;
    autoDone.current = docItem.id;
    fill();
  }, [autoFill, ready, docItem?.id]);

  const html = useMemo(() => {
    const ws = wbRef.current?.getWorksheet(active);
    if (!ws) return '';
    return sheetViewToHtml(sheetToView(ws), filled);
  }, [active, ready, version, filled]);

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
          <DialogDescription>Filled cells are highlighted. Nothing is overwritten, and the original layout is kept.</DialogDescription>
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
        {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {!ready && !error && <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />Opening spreadsheet...</p>}
        {ready && (
          <>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-300 bg-white" data-testid="sheet-surface"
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
