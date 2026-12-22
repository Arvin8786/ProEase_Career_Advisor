import React, { useState, useRef, useEffect } from 'react';
import { UserProfile } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  FileUp, 
  Download, 
  Sparkles, 
  PenTool, 
  Save,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Search,
  FileText,
  ZoomIn,
  ZoomOut,
  X,
  Type as TypeIcon,
  Bold,
  Italic,
  Trash2,
  Database,
  Calendar,
  Clock,
  Eye,
  ScanLine,
  GripHorizontal,
  Minus,
  Plus,
  Move
} from 'lucide-react';
import { pdfjsLib } from '@/lib/pdfWorker';
import * as XLSX from 'xlsx';
import { SpreadsheetViewer } from './SpreadsheetViewer';
import { WordDocumentViewer } from './WordDocumentViewer';
import { FormAnswersPrompt, askableGaps, splitAnswers } from './FormAnswersPrompt';
import { readPictureForm, unrotatePoint } from '@/lib/ocrRuns';
import { answersToRemember, saveFormAnswers } from '@/lib/formMemory';
import { cn } from '@/lib/utils';
import { parseSafeJson } from '@/lib/aiUtils';
import { EditorOverlayItem, OVERLAY_TEXT_INSET } from './EditorOverlayItem';
import { extractPdfText } from '@/lib/documentText';
import { buildKnownDetails, buildFormReaderPrompt, parseAiPlacements, choiceWordsFor, dropOverlaps } from '@/lib/aiFormReader';
import { planCellFills, fitLabelFills, buildTableData, rulesFromCanvas, type PageRules } from '@/lib/cellFill';
import { exportDocumentPdf, fillPdfForm, readPdfFormFields, bytesToDataUrl } from '@/lib/pdfExport';
import {
  buildProfileFieldValues,
  planLabelFills,
  findMissingProfileFields,
  topForBaseline,
  PROFILE_FIELD_LABELS,
  matchProfileField,
  type ProfileFieldKey,
} from '@/lib/formFieldMatching';
import {
  mergeExtractedIntoProfile,
  describeProfileUpdates,
  recognizeUploadedDocument,
  type ExtractedProfile,
} from '@/lib/documentRecognition';
import { saveUploadedDoc } from '@/lib/uploadedDocsStorage';
import { DocumentGenerator } from './DocumentGenerator';
import { SignatureManager } from './SignatureManager';
import { ai, MODELS } from '@/lib/gemini';
import { motion, AnimatePresence } from 'motion/react';
import { getGeneratedDocs, GeneratedDoc as DocHistory, deleteGeneratedDoc, updateGeneratedDoc, saveGeneratedDoc } from '@/lib/documentStorage';
import { DocumentPreviewer } from './DocumentPreviewer';
import { extractProfileDetails } from '@/services/gemini';
import { updateLocalProfileField } from '@/lib/profileStorage';
import { explainAiFailure } from '@/lib/api';
import jsPDF from 'jspdf';
import { safeHtml2Canvas as html2canvas } from '@/lib/html2canvasSafe';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from '@/components/ui/dialog';

interface DocElement {
  id: string;
  type: 'text' | 'signature';
  x: number;
  y: number;
  width?: number;
  height?: number;
  content: string; // text value or image dataUrl
  fontSize?: number;
  letterSpacing?: number;
  lineHeight?: number;
  fontWeight?: string;
  fontStyle?: string;
  pageNumber?: number;
  /** The profile detail this box was filled from, so a correction can be remembered. */
  fieldKey?: string;
  /** What auto-fill put there, to tell a correction from the original answer. */
  filledValue?: string;
}

interface PdfPageContainerProps {
  pdfDoc: any;
  pageNum: number;
  zoom: number;
  elements: DocElement[];
  selectedElementId: string | null;
  draggingElementId: string | null;
  resizingElementId: string | null;
  onSelectElement: (id: string) => void;
  onUpdateElement: (id: string, updates: Partial<DocElement>) => void;
  onRemoveElement: (id: string) => void;
  onStartDrag: (e: React.PointerEvent, element: DocElement) => void;
  onStartResize: (e: React.PointerEvent, element: DocElement) => void;
  onAdjustSignatureWidth: (id: string, delta: number) => void;
  onSetSignaturePreset: (id: string, width: number) => void;
}

function PdfPageContainer({
  pdfDoc,
  pageNum,
  zoom,
  elements,
  selectedElementId,
  draggingElementId,
  resizingElementId,
  onSelectElement,
  onUpdateElement,
  onRemoveElement,
  onStartDrag,
  onStartResize,
  onAdjustSignatureWidth,
  onSetSignaturePreset
}: PdfPageContainerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let isMounted = true;
    if (!pdfDoc || !canvasRef.current) return;

    const render = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.5 * zoom });
        const canvas = canvasRef.current;
        if (!canvas || !isMounted) return;
        const context = canvas.getContext('2d');
        if (!context) return;

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        await page.render({
          canvasContext: context,
          viewport: viewport,
        }).promise;
      } catch (err) {
        console.error(`Error rendering PDF page ${pageNum}:`, err);
      }
    };

    render();
    return () => {
      isMounted = false;
    };
  }, [pdfDoc, pageNum, zoom]);

  return (
    <div data-page-container data-page-number={pageNum} className="relative bg-white shadow-sm mb-6 border border-slate-700">
      <div className="absolute -top-3 left-3 z-30 bg-slate-900/80 text-white px-3 py-0.5 rounded-full text-[10px] font-semibold pointer-events-none">
        Page {pageNum}
      </div>
      <canvas ref={canvasRef} className="max-w-full h-auto block" />

      {elements.map((el) => (
        <EditorOverlayItem
          key={el.id}
          el={el}
          isSelected={selectedElementId === el.id}
          isDragging={draggingElementId === el.id}
          isResizing={resizingElementId === el.id}
          onSelect={onSelectElement}
          onUpdate={onUpdateElement}
          onRemove={onRemoveElement}
          onStartDrag={onStartDrag}
          onStartResize={onStartResize}
          onAdjustSignatureWidth={onAdjustSignatureWidth}
          onSetSignaturePreset={onSetSignaturePreset}
        />
      ))}
    </div>
  );
}

interface DocumentEditorProps {
  profile: UserProfile | null;
}

export function DocumentEditor({ profile }: DocumentEditorProps) {
  const [view, setView] = useState<'editor' | 'generator' | 'vault'>('generator');
  const [file, setFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  // Details the form asked for that the profile lacks, and answers typed for them in this session.
  const [missingKeys, setMissingKeys] = useState<string[]>([]);
  const sessionAnswers = useRef<Record<string, string>>({});
  const profileWithAnswers = () => {
    const { formAnswers, profileFields } = splitAnswers(sessionAnswers.current);
    return profile ? { ...profile, ...profileFields, formAnswers: { ...(profile.formAnswers || {}), ...formAnswers } } : profile;
  };
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Interactive Editor States
  const [elements, setElements] = useState<DocElement[]>([]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [showScanEdit, setShowScanEdit] = useState(false);
  const [baseContent, setBaseContent] = useState<string | null>(null);
  const [aiStatusMsg, setAiStatusMsg] = useState<string | null>(null);
  const [showSolverDialog, setShowSolverDialog] = useState(false);
  const [solverQuestion, setSolverQuestion] = useState('Solve questions and fill all required form spaces from my profile');
  const editorRef = useRef<HTMLDivElement>(null);

  // Vault States
  const [vaultDocs, setVaultDocs] = useState<DocHistory[]>([]);
  const [isVaultLoading, setIsVaultLoading] = useState(false);
  const [isSavingToVault, setIsSavingToVault] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [previewVaultDoc, setPreviewVaultDoc] = useState<any>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Extraction State
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedProfile, setExtractedProfile] = useState<ExtractedProfile | null>(null);
  const [showExtractionConfirm, setShowExtractionConfirm] = useState(false);
  const [extractionNote, setExtractionNote] = useState<string | null>(null);

  // The file itself, kept so downloads keep the original pages and form fields.
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [documentText, setDocumentText] = useState('');
  const [formFieldCount, setFormFieldCount] = useState(0);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const [sheetDoc, setSheetDoc] = useState<any>(null);
  const [wordDoc, setWordDoc] = useState<any>(null);

  const pendingProfileUpdates = profile && extractedProfile ? mergeExtractedIntoProfile(profile, extractedProfile) : {};
  const pendingProfileChanges = profile ? describeProfileUpdates(pendingProfileUpdates, profile) : [];

  useEffect(() => {
    if (view === 'vault' && profile?.uid) {
      loadVault();
    }
  }, [view, profile?.uid]);

  const handleApplyExtraction = async () => {
    if (!profile?.uid || !extractedProfile) return;
    if (!pendingProfileChanges.length) {
      setShowExtractionConfirm(false);
      return;
    }
    setLoading(true);
    try {
      // Adds new roles, schools and skills, and fills only empty contact details.
      await updateLocalProfileField(profile.uid, { ...pendingProfileUpdates, updatedAt: new Date() } as any);
      setShowExtractionConfirm(false);
      setExtractedProfile(null);
      setAiStatusMsg(`Your profile is updated: ${pendingProfileChanges.join(', ').toLowerCase()}.`);
      setTimeout(() => setAiStatusMsg(null), 6000);
    } catch (error) {
      console.error("Failed to update profile from extraction:", error);
      alert("Your profile could not be updated. Please check your connection and storage, then try again.");
    } finally {
      setLoading(false);
    }
  };

  /** First page as a picture, for reading scans with AI. */
  const firstPageImage = async (): Promise<{ data: string; mimeType: string } | undefined> => {
    if (imageDataUrl) {
      const [head, data] = imageDataUrl.split(',');
      return { data, mimeType: head.match(/data:([^;]+)/)?.[1] || 'image/png' };
    }
    if (pdfDoc) {
      try {
        const page = await pdfDoc.getPage(1);
        const viewport = page.getViewport({ scale: 1.6 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        await page.render({ canvasContext: ctx, viewport }).promise;
        return { data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1], mimeType: 'image/jpeg' };
      } catch (err) {
        console.warn('Could not picture the first page:', err);
      }
    }
    return undefined;
  };

  const startExtraction = async () => {
    const textToParse = (baseContent || documentText || '').trim();
    setIsExtracting(true);
    setExtractionNote(null);
    try {
      // Scans and photos have no text layer, so the AI reads the picture instead.
      const image = textToParse.length < 40 ? await firstPageImage() : undefined;
      if (!textToParse && !image) {
        alert("This file has no text to read. Upload a PDF, Word, text or picture file.");
        return;
      }
      const result = await extractProfileDetails(textToParse, image);
      if (!result) {
        alert(image
          ? "I couldn't read this scan. The AI reader may be offline; please try again in a moment, or upload a PDF or Word copy."
          : "I couldn't find profile details in this document.");
        return;
      }
      if (result.source === 'basic') {
        setExtractionNote("The AI reader couldn't be reached, so only contact details and skills were read. Try again later for work history and education.");
      }
      setExtractedProfile(result);
      setShowExtractionConfirm(true);
    } catch (e) {
      console.error("Extraction failed:", e);
      alert("Reading this document failed. Please try again.");
    } finally {
      setIsExtracting(false);
    }
  };

  // Offer to fill an empty profile from the first document opened in this session.
  useEffect(() => {
    const hasText = Boolean((documentText || baseContent || '').trim());
    if (profile && ((profile.experience?.length || 0) === 0 || !profile.professionalSummary) && hasText && view === 'editor' && !isExtracting && !extractedProfile) {
       const hasOffered = sessionStorage.getItem('extraction_offered');
       if (!hasOffered) {
         sessionStorage.setItem('extraction_offered', 'true');
         setTimeout(() => {
            if (confirm("Your career profile is mostly empty. Should I read this document and suggest details to add? You'll see everything before it's saved.")) {
              startExtraction();
            }
         }, 1200);
       }
    }
  }, [profile, baseContent, documentText, view]);

  const loadVault = async () => {
    if (!profile?.uid) return;
    setIsVaultLoading(true);
    const docs = await getGeneratedDocs(profile.uid);
    setVaultDocs(docs);
    setIsVaultLoading(false);
  };

  const addTextElement = (content: string, isBase = true) => {
    if (isBase) {
      setBaseContent(content);
      setImageUrl(null);
      setPdfDoc(null);
      setNumPages(1);
      setCurrentPage(1);
    } else {
      const newElement: DocElement = {
        id: Math.random().toString(36).substr(2, 9),
        type: 'text',
        x: 10,
        y: 10,
        content: content.substring(0, 5000), 
        fontSize: 14,
        letterSpacing: 0,
        lineHeight: 1.2,
        fontWeight: 'normal',
        fontStyle: 'normal'
      };
      setElements(prev => [...prev, newElement]);
    }
  };

  const loadPdfFromBytes = async (bytes: Uint8Array) => {
    // pdf.js takes ownership of the buffer it is given, so hand it a copy.
    const pdf = await pdfjsLib.getDocument({
      data: bytes.slice(),
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.7.284/cmaps/',
      cMapPacked: true,
    }).promise;
    setPdfBytes(bytes);
    setPdfDoc(pdf);
    setNumPages(pdf.numPages);
    return pdf;
  };

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    e.target.value = '';
    if (!selectedFile) return;

    setFile(selectedFile);
    setLoading(true);
    setPdfDoc(null);
    setPdfBytes(null);
    setImageUrl(null);
    setImageDataUrl(null);
    setBaseContent(null);
    setDocumentText('');
    setFormFieldCount(0);
    setFileNotice(null);
    setNumPages(0);
    setElements([]);

    const name = selectedFile.name.toLowerCase();
    try {
      if (selectedFile.type === 'application/pdf' || name.endsWith('.pdf')) {
        const bytes = new Uint8Array(await selectedFile.arrayBuffer());
        const pdf = await loadPdfFromBytes(bytes);
        setCurrentPage(1);
        const fields = await readPdfFormFields(bytes).catch(() => []);
        setFormFieldCount(fields.length);
        const text = await extractPdfText(pdf).catch(() => '');
        setDocumentText(text);
        if (fields.length) {
          setFileNotice(`This PDF has ${fields.length} fillable ${fields.length === 1 ? 'box' : 'boxes'}. Auto-fill puts your details straight into them.`);
        } else if (!text.trim()) {
          setFileNotice('This PDF is a scan with no text layer, so Auto-fill and Sync to Profile use the AI reader.');
        }
      } else if (selectedFile.type.startsWith('image/')) {
        const url = URL.createObjectURL(selectedFile);
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(selectedFile);
        });
        setImageUrl(url);
        setImageDataUrl(dataUrl);
        setNumPages(1);
        setCurrentPage(1);
      } else if (name.endsWith('.docx')) {
        // Word forms open in the Word view and are filled inside the file, keeping their layout.
        const bytes = new Uint8Array(await selectedFile.arrayBuffer());
        setFile(null);
        setWordDoc({
          id: `upload-${Date.now()}`, userId: profile?.uid || '', title: selectedFile.name.replace(/\.[^/.]+$/, ''),
          fileName: selectedFile.name, fileType: selectedFile.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          fileData: bytesToDataUrl(bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), fileSize: bytes.length,
          category: 'other', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        });
      } else if (name.endsWith('.doc')) {
        setFile(null);
        alert('Old Word files (.doc) can\'t be opened here. Please save it as .docx or PDF in Word and upload that.');
      } else if (name.endsWith('.xlsx') || name.endsWith('.xlsm') || name.endsWith('.xls') || name.endsWith('.csv')) {
        // Spreadsheets open in their own grid view so they look like the original and fill in place.
        const bytes = new Uint8Array(await selectedFile.arrayBuffer());
        setFile(null);
        setSheetDoc({
          id: `upload-${Date.now()}`, userId: profile?.uid || '', title: selectedFile.name.replace(/\.[^/.]+$/, ''),
          fileName: selectedFile.name, fileType: selectedFile.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          fileData: bytesToDataUrl(bytes, selectedFile.type || 'application/octet-stream'), fileSize: bytes.length,
          category: 'other', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        });
      } else {
        const text = await selectedFile.text();
        addTextElement(text);
      }
    } catch (error) {
      console.error("File Load Error:", error);
      setFile(null);
      alert('This file could not be opened. If it is a PDF with a password, remove the password and try again.');
    } finally {
      setLoading(false);
    }
  };



  const captureEditorPages = async (): Promise<{
    pageImages: Array<{ page: number; data: string; mimeType: string }>;
    extractedTextLines: string[];
    localLabelCandidates: Array<{ page: number; text: string; x: number; y: number; widthPct: number; heightPct?: number }>;
    rulesByPage: Record<number, PageRules>;
    pictureByPage: Record<number, { skew: number; width: number; height: number }>;
  }> => {
    const rulesByPage: Record<number, PageRules> = {};
    const pictureByPage: Record<number, { skew: number; width: number; height: number }> = {};
    const readPicture = async (source: HTMLCanvasElement | HTMLImageElement, page: number) => {
      try {
        setAiStatusMsg('Reading the picture on this device. The first time takes a little longer.');
        const reading = await readPictureForm(source as any, page);
        localLabelCandidates.push(...reading.runs);
        rulesByPage[page] = reading.rules;
        pictureByPage[page] = reading;
      } catch (err) {
        console.warn(`Could not read page ${page} on this device:`, err);
      }
    };
    const pageImages: Array<{ page: number; data: string; mimeType: string }> = [];
    const extractedTextLines: string[] = [];
    const localLabelCandidates: Array<{ page: number; text: string; x: number; y: number; widthPct: number; heightPct?: number }> = [];

    if (pdfDoc) {
      const canvases = editorRef.current?.querySelectorAll('canvas') || [];
      const pagesToScan = Math.min(numPages || pdfDoc.numPages || 1, 5);
      for (let p = 1; p <= pagesToScan; p++) {
        let imgBase64 = '';
        let pageCanvas: HTMLCanvasElement | null = null;
        const domCanvas = canvases[p - 1] as HTMLCanvasElement | undefined;
        if (domCanvas && domCanvas.width > 0 && domCanvas.height > 0) {
          imgBase64 = domCanvas.toDataURL('image/jpeg', 0.85).split(',')[1];
          rulesByPage[p] = rulesFromCanvas(domCanvas);
          pageCanvas = domCanvas;
        }
        try {
          const page = await pdfDoc.getPage(p);
          const viewport = page.getViewport({ scale: 1.3 });
          if (!imgBase64) {
            const offCanvas = document.createElement('canvas');
            offCanvas.width = viewport.width;
            offCanvas.height = viewport.height;
            const ctx = offCanvas.getContext('2d');
            if (ctx) {
              await page.render({ canvasContext: ctx, viewport }).promise;
              imgBase64 = offCanvas.toDataURL('image/jpeg', 0.85).split(',')[1];
              rulesByPage[p] = rulesFromCanvas(offCanvas);
              pageCanvas = offCanvas;
            }
          }
          const textContent = await page.getTextContent();
          const pageLines: string[] = [];
          for (const item of textContent.items as any[]) {
            const str = (item.str || '').trim();
            if (!str) continue;
            const tx = item.transform?.[4] ?? 0;
            const ty = item.transform?.[5] ?? 0;
            const [vx, vy] = viewport.convertToViewportPoint(tx, ty);
            const xPct = Math.max(0, Math.min(98, Number(((vx / viewport.width) * 100).toFixed(1))));
            const yPct = Math.max(0, Math.min(98, Number(((vy / viewport.height) * 100).toFixed(1))));
            const widthPct = Math.max(2, Number((((item.width * viewport.scale) / viewport.width) * 100).toFixed(1)));
            pageLines.push(`"${str}" @ (x:${xPct}%, y:${yPct}%, w:${widthPct}%)`);
            localLabelCandidates.push({ page: p, text: str, x: xPct, y: yPct, widthPct, heightPct: Number((((item.height || 0) * viewport.scale) / viewport.height * 100).toFixed(2)) || undefined });
          }
          if (pageLines.length > 0) {
            extractedTextLines.push(`PAGE ${p} TEXT COORDINATES:\n${pageLines.slice(0, 120).join('\n')}`);
          }
        } catch (err) {
          console.warn(`PDF page ${p} extraction notice:`, err);
        }
        // A scanned page has no text layer: read its words on this device.
        if (pageCanvas && !localLabelCandidates.some(c => c.page === p)) await readPicture(pageCanvas, p);
        if (imgBase64) {
          pageImages.push({ page: p, data: imgBase64, mimeType: 'image/jpeg' });
        }
      }
    } else if (imageUrl) {
      try {
        const img = new Image();
        img.src = imageUrl;
        await img.decode();
        await readPicture(img, 1);
      } catch (err) {
        console.warn('Could not open the picture:', err);
      }
      try {
        const resp = await fetch(imageUrl);
        const blob = await resp.blob();
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
          reader.readAsDataURL(blob);
        });
        if (dataUrl) {
          pageImages.push({ page: 1, data: dataUrl, mimeType: blob.type || 'image/png' });
        }
      } catch (e) {
        console.warn("Failed to read imageUrl:", e);
      }
    } else if (editorRef.current) {
      try {
        const canvas = await html2canvas(editorRef.current, {
          scale: 1,
          useCORS: true,
          backgroundColor: '#ffffff'
        });
        const b64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
        if (b64) pageImages.push({ page: 1, data: b64, mimeType: 'image/jpeg' });
      } catch (err) {
        console.warn("html2canvas capture notice:", err);
      }
    }

    return { pageImages, extractedTextLines, localLabelCandidates, rulesByPage, pictureByPage };
  };

  /** On-screen size of each page, in CSS pixels. */
  const measurePages = (): Record<number, { width: number; height: number }> => {
    const out: Record<number, { width: number; height: number }> = {};
    editorRef.current?.querySelectorAll<HTMLElement>('[data-page-container]').forEach((node) => {
      const n = Number(node.dataset.pageNumber || 1);
      const target = (node.querySelector('canvas, img') as HTMLElement | null) || node;
      const r = target.getBoundingClientRect();
      if (r.width > 0) out[n] = { width: r.width, height: r.height };
    });
    return out;
  };

  const handleAiAutoFill = async () => {
    if (!profile) {
      setAiStatusMsg('Sign in to fill documents from your profile.');
      return;
    }
    setIsAiProcessing(true);
    setAiStatusMsg(null);

    const values = buildProfileFieldValues(profileWithAnswers(), { today: new Date() });
    const showMsg = (msg: string) => {
      setAiStatusMsg(msg);
      setTimeout(() => setAiStatusMsg(null), 9000);
    };
    const missingNote = (keys: string[]) => keys.length
      ? ` Your profile has no ${keys.slice(0, 4).map(k => PROFILE_FIELD_LABELS[k as keyof typeof PROFILE_FIELD_LABELS].toLowerCase()).join(', ')} yet, so ${keys.length === 1 ? 'that box was' : 'those boxes were'} left empty.`
      : '';

    try {
      // 1. A PDF with real form boxes: fill the boxes themselves.
      if (pdfBytes && formFieldCount > 0) {
        const { bytes, filled, fields } = await fillPdfForm(pdfBytes, values, buildTableData(profile));
        if (filled.length) await loadPdfFromBytes(bytes);
        setMissingKeys(fields.filter(f => f.kind === 'text' && !f.value && !filled.includes(f.name)).map(f => matchProfileField(f.name.split('.').pop() || f.name)).filter((k): k is ProfileFieldKey => !!k && !values[k]));
        const empty = fields.filter(f => f.kind === 'text' && !f.value).length - filled.length;
        showMsg(filled.length
          ? `Filled ${filled.length} of ${fields.length} form boxes from your profile.${empty > 0 ? ` ${empty} ${empty === 1 ? 'box needs' : 'boxes need'} details your profile doesn't have, so you can type ${empty === 1 ? 'it' : 'them'} in after download.` : ''}`
          : `This form's ${fields.length} boxes don't ask for anything in your profile, or are already filled.`);
        return;
      }

      // 2. Printed labels such as "Name: ______": write the value on the line.
      const { pageImages, extractedTextLines, localLabelCandidates, rulesByPage, pictureByPage } = await captureEditorPages();
      const sizes = measurePages();
      // Positions planned on a straightened picture go back onto the picture as shown.
      const shown = (page: number, x: number, y: number) => {
        const pic = pictureByPage[page];
        return pic ? unrotatePoint(x, y, pic.skew, pic.width, pic.height) : { x, y };
      };
      const rawPlanned = planLabelFills(localLabelCandidates, values);
      // Table cells first, then label answers fitted inside their own cells.
      const cellFills = planCellFills(localLabelCandidates, rulesByPage, values, buildTableData(profile), sizes);
      const planned = rawPlanned.filter(f => f.key === 'signature');
      const fittedLabels = fitLabelFills(rawPlanned, localLabelCandidates, rulesByPage, sizes, cellFills);
      const missing = findMissingProfileFields(localLabelCandidates, values);
      setMissingKeys(missing);
      let newElements: DocElement[] = planned.map((fill) => {
        const pageHeight = sizes[fill.page]?.height || 0;
        const height = 45;
        const width = 112;
        const at = shown(fill.page, fill.x, fill.baseline);
        const top = pageHeight ? at.y - (height / pageHeight) * 100 + 0.4 : at.y - 3;
        return { id: Math.random().toString(36).slice(2, 11), type: 'signature', pageNumber: fill.page, x: at.x, y: Math.max(0, top), content: fill.value, width, height };
      });
      // Table cells and boxes: the answer goes inside the cell, fitted to its size.
      newElements = [...newElements, ...[...fittedLabels, ...cellFills].map((fill): DocElement => {
        const at = shown(fill.page, fill.x, fill.baseline);
        return {
          id: Math.random().toString(36).slice(2, 11),
          type: 'text',
          pageNumber: fill.page,
          x: at.x,
          y: topForBaseline(at.y, fill.fontSize, sizes[fill.page]?.height || 0, OVERLAY_TEXT_INSET.top),
          content: fill.value,
          fontSize: fill.fontSize,
          fontWeight: 'normal',
          fontStyle: 'normal',
          fieldKey: fill.key !== 'table' ? String(fill.key) : undefined,
          filledValue: fill.value,
        };
      })];

      // 3. The AI reader runs alongside the rules on every page, for labels, boxes and options the rules miss.
      let usedAi = false;
      let aiFailed = false;
      let aiError: unknown = null;
      if (pageImages.length) {
        const data = buildTableData(profile);
        const known = buildKnownDetails(values, data, profile);
        const prompt = buildFormReaderPrompt({
          known, hasSignature: Boolean(values.signature), textLines: extractedTextLines,
          alreadyFilled: newElements.map(el => `${(el.content || '').replace(/\n/g, ' ')} at page ${el.pageNumber || 1} x${Math.round(el.x)} y${Math.round(el.y)}`),
        });
        const parts: any[] = [{ text: prompt }];
        for (const img of pageImages) {
          parts.push({ text: `Document page ${img.page}:` });
          parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
        try {
          const result: any = await Promise.race([
            ai.models.generateContent({ model: MODELS.hydrogen, contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json' } }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('The AI reader took too long')), 40000)),
          ]);
          const found = dropOverlaps(
            parseAiPlacements(parseSafeJson(result?.text, [] as any[]), known, choiceWordsFor(values), numPages || 1),
            newElements.map(el => ({ page: el.pageNumber || 1, x: el.x, y: el.y, content: el.content })),
          );
          if (found.length) usedAi = true;
          newElements = [...newElements, ...found.map((f): DocElement => ({
            id: Math.random().toString(36).slice(2, 11),
            type: 'text',
            pageNumber: f.page,
            x: f.type === 'checkbox' ? Math.max(0, f.x - 0.6) : f.x,
            y: f.type === 'checkbox' ? Math.max(0, f.y - 0.9) : f.y,
            content: f.type === 'checkbox' ? 'X' : f.content,
            fontSize: f.type === 'checkbox' ? 14 : 13,
            fontWeight: f.type === 'checkbox' ? 'bold' : 'normal',
            fontStyle: 'normal',
          }))];
        } catch (err) {
          aiFailed = true;
          aiError = err;
          console.warn('AI form reader unavailable:', err);
        }
      }
      if (aiFailed && !newElements.length) {
        showMsg(`I couldn't find labelled blanks in the text of this document. ${explainAiFailure(aiError)} Please try again in a moment, or add text and your signature by hand.`);
        return;
      }

      if (!newElements.length) {
        showMsg(`I couldn't find blanks on this document that match your profile.${missingNote(missing)} You can still add text and your signature by hand.`);
        return;
      }

      // Don't add the same value twice on the same line if Auto-fill runs again.
      const existing = new Set(elements.map(el => `${el.pageNumber || 1}|${Math.round(el.y)}|${el.content}`));
      const fresh = newElements.filter(el => !existing.has(`${el.pageNumber || 1}|${Math.round(el.y)}|${el.content}`));
      setElements(prev => [...prev, ...fresh]);
      const readOnDevice = Object.keys(pictureByPage).length > 0;
      showMsg(`Placed ${fresh.length} ${fresh.length === 1 ? 'detail' : 'details'} from your profile${usedAi ? ' (found by the AI reader, so check the positions)' : readOnDevice ? ' (read from the picture on this device, so check the positions)' : ''}. Drag any that need adjusting.${missingNote(missing)}`);
    } catch (error) {
      console.error("Auto-fill Error:", error);
      showMsg("Auto-fill couldn't read this document. You can still add text and your signature by hand.");
    } finally {
      setIsAiProcessing(false);
    }
  };

  const addText = () => {
    const newElement: DocElement = {
      id: Math.random().toString(36).substr(2, 9),
      type: 'text',
      x: 10,
      y: 10,
      content: 'New Text',
      fontSize: 16,
      letterSpacing: 0,
      lineHeight: 1.2,
      fontWeight: 'normal',
      fontStyle: 'normal',
      pageNumber: currentPage || 1
    };
    setElements([...elements, newElement]);
    setSelectedElementId(newElement.id);
  };

  const handleAddSignature = (signatureDataUrl: string) => {
    const newElement: DocElement = {
      id: Math.random().toString(36).substr(2, 9),
      type: 'signature',
      x: 10,
      y: 10,
      content: signatureDataUrl,
      width: 150,
      height: 60,
      pageNumber: currentPage || 1
    };
    setElements([...elements, newElement]);
    setSelectedElementId(newElement.id);
    setIsSignatureModalOpen(false);
  };

  const updateElement = (id: string, updates: Partial<DocElement>) => {
    setElements(elements.map(el => el.id === id ? { ...el, ...updates } : el));
  };

  const removeElement = (id: string) => {
    setElements(elements.filter(el => el.id !== id));
    setSelectedElementId(null);
  };

  // ---------------------------------------------------------------------------
  // DIRECT POINTER DRAG & RESIZE ENGINE
  // ---------------------------------------------------------------------------
  const [draggingElementId, setDraggingElementId] = useState<string | null>(null);
  const [resizingElementId, setResizingElementId] = useState<string | null>(null);

  const handleStartDrag = (e: React.PointerEvent, element: DocElement) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedElementId(element.id);

    // Positions are a share of the item's own page, so measure that page.
    const container = ((e.currentTarget as HTMLElement).closest('[data-page-container]') as HTMLElement | null) || editorRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const startPointerX = e.clientX;
    const startPointerY = e.clientY;
    const startElX = element.x;
    const startElY = element.y;

    setDraggingElementId(element.id);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaPxX = moveEvent.clientX - startPointerX;
      const deltaPxY = moveEvent.clientY - startPointerY;

      const deltaPercentX = (deltaPxX / rect.width) * 100;
      const deltaPercentY = (deltaPxY / rect.height) * 100;

      const newX = Math.max(0, Math.min(95, startElX + deltaPercentX));
      const newY = Math.max(0, Math.min(95, startElY + deltaPercentY));

      updateElement(element.id, {
        x: Math.round(newX * 100) / 100,
        y: Math.round(newY * 100) / 100
      });
    };

    const handlePointerUp = () => {
      setDraggingElementId(null);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const handleStartResize = (e: React.PointerEvent, element: DocElement) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedElementId(element.id);

    const startPointerX = e.clientX;
    const startWidth = element.width || 150;
    const startHeight = element.height || Math.round(startWidth * 0.4);
    const aspectRatio = startHeight / (startWidth || 1);

    setResizingElementId(element.id);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const deltaX = (moveEvent.clientX - startPointerX) / (zoom || 1);
      const newWidth = Math.max(50, Math.min(420, Math.round(startWidth + deltaX)));
      const newHeight = Math.round(newWidth * aspectRatio);

      updateElement(element.id, {
        width: newWidth,
        height: newHeight
      });
    };

    const handlePointerUp = () => {
      setResizingElementId(null);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const handleAdjustSignatureWidth = (elementId: string, delta: number) => {
    const el = elements.find(item => item.id === elementId);
    if (!el) return;
    const curW = el.width || 150;
    const curH = el.height || Math.round(curW * 0.4);
    const ratio = curH / (curW || 1);
    const newW = Math.max(60, Math.min(400, curW + delta));
    updateElement(elementId, {
      width: newW,
      height: Math.round(newW * ratio)
    });
  };

  const handleSetSignaturePreset = (elementId: string, targetWidth: number) => {
    const el = elements.find(item => item.id === elementId);
    if (!el) return;
    const curW = el.width || 150;
    const curH = el.height || Math.round(curW * 0.4);
    const ratio = curH / (curW || 1);
    updateElement(elementId, {
      width: targetWidth,
      height: Math.round(targetWidth * ratio)
    });
  };

  const downloadBytes = (bytes: Uint8Array, fileName: string) => {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  /** Builds the finished PDF: the original pages, filled form boxes, and everything placed on top. */
  const buildFinishedPdf = async (): Promise<Uint8Array> => {
    const sizes = measurePages();
    const pageDisplayWidths = Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, v.width]));
    if (pdfBytes) {
      const { bytes } = await exportDocumentPdf({ pdfBytes }, elements, { pageDisplayWidths, textInsetPx: OVERLAY_TEXT_INSET });
      return bytes;
    }
    if (imageDataUrl) {
      const { bytes } = await exportDocumentPdf({ imageDataUrl }, elements, { pageDisplayWidths, textInsetPx: OVERLAY_TEXT_INSET });
      return bytes;
    }
    // Text documents (Word, Excel, text): picture the page and split it across A4 pages.
    const target = editorRef.current?.querySelector('[data-page-container]') as HTMLElement | null;
    if (!target) throw new Error('Nothing to export');
    const canvas = await html2canvas(target, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const sliceHeightPx = Math.floor((canvas.width * pageH) / pageW);
    for (let y = 0, i = 0; y < canvas.height; y += sliceHeightPx, i++) {
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(sliceHeightPx, canvas.height - y);
      slice.getContext('2d')?.drawImage(canvas, 0, y, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (i > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageW, (slice.height * pageW) / slice.width);
    }
    return new Uint8Array(pdf.output('arraybuffer'));
  };

  const finishedFileName = () => `${(file?.name || 'document').replace(/\.[^.]+$/, '')}_filled.pdf`;

  /** Keeps corrections to saved answers (notice period, IC number...) for the next form. */
  const rememberCorrections = () => {
    const edited = elements.filter(el => el.type === 'text' && el.fieldKey && el.content !== el.filledValue).map(el => ({ key: el.fieldKey, value: el.content }));
    const answers = answersToRemember(edited, profileWithAnswers()?.formAnswers);
    if (!Object.keys(answers).length) return '';
    sessionAnswers.current = { ...sessionAnswers.current, ...answers };
    void saveFormAnswers(profileWithAnswers(), answers).catch(() => {});
    return `I'll use your changes to ${Object.keys(answers).map(k => PROFILE_FIELD_LABELS[k as ProfileFieldKey].toLowerCase()).join(', ')} on your next forms.`;
  };

  /** Saves answers typed into the prompt, then fills again with them. */
  const handleSaveGapAnswers = async (typed: Record<string, string>) => {
    const { formAnswers, profileFields } = splitAnswers(typed);
    sessionAnswers.current = { ...sessionAnswers.current, ...formAnswers, ...profileFields };
    if (profile?.uid) {
      try {
        if (Object.keys(formAnswers).length) await saveFormAnswers(profileWithAnswers(), formAnswers);
        if (Object.keys(profileFields).length) await updateLocalProfileField(profile.uid, { ...profileFields, updatedAt: new Date() } as any);
      } catch (e) {
        console.warn('Could not save the answers:', e);
      }
    }
    setMissingKeys([]);
    await handleAiAutoFill();
  };

  const handleDownload = async () => {
    if (!file) return;
    setSelectedElementId(null);
    setIsDownloading(true);
    try {
      const remembered = rememberCorrections();
      if (remembered) { setAiStatusMsg(remembered); setTimeout(() => setAiStatusMsg(null), 6000); }
      downloadBytes(await buildFinishedPdf(), finishedFileName());
    } catch (error) {
      console.error("Download failed:", error);
      alert("The PDF could not be made. Please try again; if it keeps failing, the file may be protected.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSaveToVault = async () => {
    if (!profile?.uid || !file) return;
    setSelectedElementId(null);
    setIsSavingToVault(true);
    try {
      const remembered = rememberCorrections();
      const bytes = await buildFinishedPdf();
      const recognised = recognizeUploadedDocument(documentText || baseContent || '', file.name);
      await saveUploadedDoc(profile.uid, {
        userId: profile.uid,
        category: recognised.category,
        title: recognised.title || file.name.replace(/\.[^.]+$/, ''),
        fileName: finishedFileName(),
        fileSize: bytes.length,
        fileType: 'application/pdf',
        fileData: bytesToDataUrl(bytes),
        companyName: recognised.companyName,
        issueDate: recognised.issueDate,
        notes: 'Filled in the document editor.',
      });
      alert(`Saved to My Documents in your Career Vault as a PDF.${remembered ? ` ${remembered}` : ''}`);
    } catch (error) {
      console.error("Save to vault failed:", error);
      alert("The document could not be saved. Please check your storage and try again.");
    } finally {
      setIsSavingToVault(false);
    }
  };

  return (
    <div className="space-y-8" data-pwa-editor={view === 'editor' ? '' : undefined}>
      <PageHeader
        title="Documents"
        description="Create, store and edit your career documents."
        actions={(
          <Segmented label="Documents sections" value={view} onChange={(id) => { setView(id); if (id === 'vault') window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            items={[{ id: 'generator', label: 'Create', icon: Sparkles }, { id: 'vault', label: 'Saved', icon: Database }, { id: 'editor', label: 'Editor', icon: FileText }]} />
        )}
      />

      {view === 'generator' ? (
        <DocumentGenerator profile={profile} />
      ) : view === 'vault' ? (
        <div className="space-y-10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="bg-primary/10 p-3 rounded-2xl">
                 <Database className="h-6 w-6 text-primary" />
              </div>
              <div>
                <h2 className="font-display text-3xl font-semibold tracking-tight">Documents</h2>
                <p className="text-slate-500 text-sm font-medium">Your historical records and generated professional assets.</p>
              </div>
            </div>
            {isVaultLoading && (
              <div className="flex items-center gap-2 text-primary font-bold text-sm bg-primary/5 px-4 py-2 rounded-full animate-pulse">
                <Loader2 className="h-4 w-4 animate-spin" />
                Updating Vault...
              </div>
            )}
          </div>

          {vaultDocs.length === 0 && !isVaultLoading ? (
            <Card className="pe-card flex flex-col items-center justify-center p-24 text-center">
              <div className="bg-slate-50 p-12 rounded-3xl mb-10 shadow-inner border border-slate-100 relative group overflow-hidden">
                <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                <Database className="h-20 w-20 text-primary/30 relative z-10" />
              </div>
              <CardTitle className="mb-4 text-lg font-semibold tracking-tight text-slate-900">Your Vault is Empty</CardTitle>
              <CardDescription className="max-w-md mx-auto text-xl leading-relaxed text-slate-500 font-medium">
                Generate your first professional assets using the AI Generator to begin building your career vault.
              </CardDescription>
              <Button 
                onClick={() => setView('generator')} 
                className="mt-10 rounded-2xl h-16 px-10 font-bold text-lg shadow-sm shadow-primary/20 hover:scale-105 transition-transform"
              >
                Go to AI Generator
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {vaultDocs.map((doc) => (
                <motion.div
                  key={doc.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  whileHover={{ y: -8 }}
                  className="pe-card p-8 group relative flex flex-col h-full"
                >
                  <div className="flex items-start justify-between mb-8">
                    <div className={cn(
                      "p-5 rounded-xl transition-all group-hover:rotate-6 shadow-sm",
                      doc.type === 'resume' ? 'bg-blue-50 text-blue-600 border border-blue-100/50' :
                      doc.type === 'cover_letter' ? 'bg-purple-50 text-purple-600 border border-purple-100/50' :
                      'bg-orange-50 text-orange-600 border border-orange-100/50'
                    )}>
                      <FileText className="h-8 w-8" />
                    </div>
                    <div className="bg-slate-50 px-4 py-2 rounded-2xl border border-slate-100 flex flex-col items-end">
                      <div className="flex items-center gap-1.5 text-[9px] font-semibold text-slate-400">
                        <Calendar className="h-3 w-3" />
                        {doc.createdAt instanceof Date ? doc.createdAt.toLocaleDateString() : 'Just now'}
                      </div>
                      <div className="flex items-center gap-1.5 text-[9px] font-semibold text-slate-400">
                        <Clock className="h-3 w-3" />
                        {doc.createdAt instanceof Date ? doc.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </div>
                    </div>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-4 right-4 h-8 w-8 rounded-full text-slate-300 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all z-10"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (confirm('Delete this document from vault?')) {
                          try {
                            await deleteGeneratedDoc(profile!.uid, doc.id);
                            loadVault();
                          } catch (error) {
                            console.error("Delete failed:", error);
                            alert("Unable to delete document. Access might be restricted or network is offline.");
                          }
                        }
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  
                  <div className="flex-1">
                    <h3 className="text-2xl font-semibold tracking-tight text-slate-900 mb-2 capitalize truncate">
                      {doc.type.replace('_', ' ')}
                    </h3>
                    <p className="text-base text-slate-400 font-medium mb-8 line-clamp-2">
                      {doc.title || 'Generated Document'}
                    </p>
                  </div>

                  <div className="flex gap-4 pt-6 border-t border-slate-50 mt-auto">
                    <Button 
                      className="flex-1 text-sm tracking-tight"
                      onClick={() => {
                        setPreviewVaultDoc({
                          id: doc.id,
                          type: doc.type,
                          content: doc.content,
                          position: doc.title,
                          date: doc.createdAt instanceof Date ? doc.createdAt.toLocaleDateString() : ''
                        });
                        setIsPreviewOpen(true);
                      }}
                    >
                      <Eye className="mr-2 h-5 w-5" />
                      View Full
                    </Button>
                    <Button 
                      variant="outline"
                      size="lg"
                      className="border-slate-200 px-6 shrink-0 hover:bg-red-500 hover:text-white hover:border-red-500 transition-all group/del"
                      onClick={async () => {
                        if (confirm('CRITICAL: Are you sure you want to PERMANENTLY delete this document from your secure vault? This cannot be undone.')) {
                          try {
                            await deleteGeneratedDoc(profile!.uid, doc.id);
                            loadVault();
                          } catch (error) {
                            console.error("Delete failed:", error);
                            alert("Unable to delete document from vault. Access might be restricted or network is offline.");
                          }
                        }
                      }}
                    >
                      <Trash2 className="h-5 w-5 mr-2 text-red-500 group-hover/del:text-white transition-colors" />
                      Delete
                    </Button>
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          <DocumentPreviewer 
            isOpen={isPreviewOpen} 
            onClose={() => setIsPreviewOpen(false)} 
            document={previewVaultDoc} 
            profile={profile}
            onSave={async (newContent) => {
              if (previewVaultDoc?.id && profile?.uid) {
                await updateGeneratedDoc(profile.uid, previewVaultDoc.id, { content: newContent });
                loadVault(); // Reload list to show updated content
                setPreviewVaultDoc((prev: any) => ({ ...prev, content: newContent }));
                alert("Changes saved to vault successfully.");
              }
            }}
          />
        </div>
      ) : (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div />
              <div className="flex gap-2">
                <Input
                  type="file"
                  onChange={onFileChange}
                  className="hidden"
                  id="document-upload"
                  accept=".pdf,image/*,.txt,.md,.rtf,.docx,.xls,.xlsx,.csv"
                />
                <label 
                  htmlFor="document-upload" 
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-2.5 text-sm font-bold hover:bg-slate-50 cursor-pointer transition-all shadow-sm"
                >
                  <FileUp className="mr-2 h-4 w-4 text-primary" />
                  Import Document
                </label>
                
                <Button 
                  disabled={!file || isDownloading} 
                  className="px-6 bg-slate-900 hover:bg-slate-800" 
                  onClick={handleDownload}
                >
                  {isDownloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                  Download PDF
                </Button>

                <Button 
                  disabled={!file || isSavingToVault} 
                  className="px-6 bg-primary" 
                  onClick={handleSaveToVault}
                >
                  {isSavingToVault ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Save to Vault
                </Button>
                
                {file && (
                  <Button 
                    variant="outline"
                    className="border-primary/20 bg-primary/5 text-primary px-6 hover:bg-primary/10"
                    onClick={startExtraction}
                    disabled={isExtracting}
                  >
                    {isExtracting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                    Sync to Profile
                  </Button>
                )}
              </div>
            </div>

            <Dialog open={showExtractionConfirm} onOpenChange={setShowExtractionConfirm}>
              <DialogContent className="max-w-2xl rounded-2xl">
                <DialogHeader>
                  <DialogTitle className="text-2xl font-semibold tracking-tight">Add these details to your profile?</DialogTitle>
                </DialogHeader>
                <div className="space-y-5 py-4 max-h-[60vh] overflow-y-auto pr-2">
                  {pendingProfileChanges.length ? (
                    <p className="text-slate-600 font-medium">These details are new to your profile. Nothing you already entered will be changed.</p>
                  ) : (
                    <p className="text-slate-600 font-medium">Everything found in this document is already in your profile.</p>
                  )}
                  {extractionNote && (
                    <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">{extractionNote}</p>
                  )}
                  {pendingProfileChanges.length > 0 && (
                    <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
                      {pendingProfileChanges.map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  )}

                  {(pendingProfileUpdates.experience?.length || 0) > (profile?.experience?.length || 0) && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-primary">New roles</h4>
                      {pendingProfileUpdates.experience!.slice(profile?.experience?.length || 0).map((exp) => (
                        <div key={exp.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-sm">
                          <span className="font-bold text-slate-900">{exp.position || 'Role'}</span>{exp.company ? ` at ${exp.company}` : ''}
                          <span className="text-slate-500">{exp.startDate ? ` · ${exp.startDate} to ${exp.isCurrent ? 'now' : (exp.endDate || '?')}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(pendingProfileUpdates.education?.length || 0) > (profile?.education?.length || 0) && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-primary">New education</h4>
                      {pendingProfileUpdates.education!.slice(profile?.education?.length || 0).map((edu) => (
                        <div key={edu.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-sm">
                          <span className="font-bold text-slate-900">{[edu.degree, edu.field].filter(Boolean).join(' in ') || 'Qualification'}</span>{edu.school ? `, ${edu.school}` : ''}
                        </div>
                      ))}
                    </div>
                  )}

                  {(pendingProfileUpdates.skills?.length || 0) > (profile?.skills?.length || 0) && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-primary">New skills</h4>
                      <div className="flex flex-wrap gap-2">
                        {pendingProfileUpdates.skills!.slice(profile?.skills?.length || 0).map((skill) => (
                          <span key={skill} className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-100">{skill}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <DialogFooter className="gap-2">
                  <Button variant="outline" className="" onClick={() => setShowExtractionConfirm(false)}>Cancel</Button>
                  <Button className="" onClick={handleApplyExtraction} disabled={loading}>
                    {pendingProfileChanges.length ? 'Add to my profile' : 'Close'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {!file ? (
              <Card className="pe-card flex flex-col items-center justify-center p-24 text-center">
                <div className="bg-slate-50 p-10 rounded-2xl mb-8 shadow-inner border border-slate-100">
                  <FileText className="h-16 w-16 text-primary/40" />
                </div>
                <CardTitle className="mb-4 text-lg font-semibold tracking-tight">No document ready</CardTitle>
                <CardDescription className="max-w-sm mx-auto mb-10 text-lg leading-relaxed">
                  Import a PDF, Image, Word, or Text document to start your professional workflow. Use AI to detect fields and automate your paperwork.
                </CardDescription>
                <label 
                  htmlFor="document-upload" 
                  className="inline-flex items-center justify-center rounded-2xl bg-primary text-primary-foreground px-12 py-4 text-lg font-bold hover:bg-primary/90 cursor-pointer transition-all shadow-xl shadow-primary/20 active:scale-95"
                >
                  Select file
                </label>
              </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <Card className="lg:col-span-9 overflow-hidden bg-slate-900 flex flex-col items-center p-6 rounded-2xl shadow-sm border-none min-h-[85vh]">
                <div className="w-full flex items-center justify-between mb-6 text-white/70">
                  <div className="flex items-center gap-4 bg-white/5 p-2 px-4 rounded-2xl border border-white/10">
                    <FileText className="h-4 w-4 text-primary" />
                    <span className="text-sm font-semibold text-white">
                      {numPages > 0 ? `${numPages} Pages Loaded (All Visible)` : imageUrl ? 'Image Document' : 'Document Editor'}
                    </span>
                  </div>
                  <div className="flex gap-3">
                    <div className="flex items-center bg-white/5 rounded-xl p-1 border border-white/10">
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 text-white hover:bg-white/10"
                        onClick={() => setZoom(prev => Math.max(0.5, prev - 0.1))}
                      >
                        <ZoomOut className="h-4 w-4" />
                      </Button>
                      <span className="text-[10px] font-semibold w-14 text-center text-white">
                        {Math.round(zoom * 100)}%
                      </span>
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="h-8 w-8 text-white hover:bg-white/10"
                        onClick={() => setZoom(prev => Math.min(3, prev + 0.1))}
                      >
                        <ZoomIn className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
                
                  <div className="relative bg-white shadow-sm rounded-xl overflow-auto max-h-[75vh] w-full flex justify-center border-8 border-slate-800 p-4">
                    {loading && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/50 z-10 backdrop-blur-sm">
                        <Loader2 className="h-10 w-10 animate-spin text-primary" />
                      </div>
                    )}

                    <div ref={editorRef} className="relative inline-block w-full max-w-[850px] flex flex-col items-center">
                      {pdfDoc ? (
                        Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                          <PdfPageContainer
                            key={pageNum}
                            pdfDoc={pdfDoc}
                            pageNum={pageNum}
                            zoom={zoom}
                            elements={elements.filter(el => (el.pageNumber || 1) === pageNum)}
                            selectedElementId={selectedElementId}
                            draggingElementId={draggingElementId}
                            resizingElementId={resizingElementId}
                            onSelectElement={(id) => setSelectedElementId(id)}
                            onUpdateElement={updateElement}
                            onRemoveElement={removeElement}
                            onStartDrag={handleStartDrag}
                            onStartResize={handleStartResize}
                            onAdjustSignatureWidth={handleAdjustSignatureWidth}
                            onSetSignaturePreset={handleSetSignaturePreset}
                          />
                        ))
                      ) : imageUrl ? (
                        <div data-page-container data-page-number={1} className="relative bg-white shadow-sm mb-6 border border-slate-700">
                          <img src={imageUrl} alt="Uploaded document" className="max-w-full h-auto block" />
                          {elements.map((el) => (
                            <EditorOverlayItem
                              key={el.id}
                              el={el}
                              isSelected={selectedElementId === el.id}
                              isDragging={draggingElementId === el.id}
                              isResizing={resizingElementId === el.id}
                              onSelect={(id) => setSelectedElementId(id)}
                              onUpdate={updateElement}
                              onRemove={removeElement}
                              onStartDrag={handleStartDrag}
                              onStartResize={handleStartResize}
                              onAdjustSignatureWidth={handleAdjustSignatureWidth}
                              onSetSignaturePreset={handleSetSignaturePreset}
                            />
                          ))}
                        </div>
                      ) : baseContent || elements.length > 0 ? (
                        <div 
                          data-page-container
                          data-page-number={1}
                          className="relative bg-white p-12 text-slate-900 overflow-auto text-left shadow-sm" 
                          style={{ 
                            width: '800px', 
                            minHeight: '1100px', 
                            maxWidth: '100%',
                            zoom: zoom 
                          }} 
                        >
                          {baseContent && (
                            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">
                              {baseContent}
                            </pre>
                          )}
                          {elements.map((el) => (
                            <EditorOverlayItem
                              key={el.id}
                              el={el}
                              isSelected={selectedElementId === el.id}
                              isDragging={draggingElementId === el.id}
                              isResizing={resizingElementId === el.id}
                              onSelect={(id) => setSelectedElementId(id)}
                              onUpdate={updateElement}
                              onRemove={removeElement}
                              onStartDrag={handleStartDrag}
                              onStartResize={handleStartResize}
                              onAdjustSignatureWidth={handleAdjustSignatureWidth}
                              onSetSignaturePreset={handleSetSignaturePreset}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="p-12 text-slate-400 font-bold text-xs flex flex-col items-center gap-4">
                          <FileText className="h-12 w-12 opacity-20" />
                          <span>No background rendering available. Use AI to extract text fields.</span>
                        </div>
                      )}
                    </div>
                  </div>
              </Card>

              <div className="lg:col-span-3 space-y-6">
                {/* Spacing & Style Editor (Only shown when a text element is selected) */}
                {selectedElementId && elements.find(e => e.id === selectedElementId)?.type === 'text' && (
                  <Card className="border-none shadow-xl bg-slate-900 text-white rounded-2xl overflow-hidden">
                    <CardHeader className="p-6 border-b border-white/10">
                      <CardTitle className="text-sm font-semibold text-primary font-mono flex items-center gap-2">
                        <TypeIcon className="h-4 w-4" />
                        Text Controller
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                      <div className="flex gap-2">
                        <Button 
                          size="sm" 
                          variant={elements.find(e => e.id === selectedElementId)?.fontWeight === 'bold' ? 'secondary' : 'outline'}
                          className="flex-1 rounded-xl font-semibold text-xs h-10 border-white/10"
                          onClick={() => {
                            const current = elements.find(e => e.id === selectedElementId)?.fontWeight;
                            updateElement(selectedElementId, { fontWeight: current === 'bold' ? 'normal' : 'bold' });
                          }}
                        >
                          <Bold className="h-4 w-4 mr-1" />
                          Bold
                        </Button>
                        <Button 
                          size="sm" 
                          variant={elements.find(e => e.id === selectedElementId)?.fontStyle === 'italic' ? 'secondary' : 'outline'}
                          className="flex-1 rounded-xl font-semibold text-xs h-10 border-white/10"
                          onClick={() => {
                            const current = elements.find(e => e.id === selectedElementId)?.fontStyle;
                            updateElement(selectedElementId, { fontStyle: current === 'italic' ? 'normal' : 'italic' });
                          }}
                        >
                          <Italic className="h-4 w-4 mr-1" />
                          Italic
                        </Button>
                        <Button 
                          size="sm" 
                          variant="destructive"
                          className="text-xs h-10"
                          onClick={() => removeElement(selectedElementId)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="space-y-3">
                        <div className="flex justify-between text-[10px] font-semibold text-white/40">
                          <span>Font size</span>
                          <span className="text-white">{elements.find(e => e.id === selectedElementId)?.fontSize}px</span>
                        </div>
                        <input 
                          type="range" min="8" max="72" 
                          value={elements.find(e => e.id === selectedElementId)?.fontSize || 16}
                          onChange={(e) => updateElement(selectedElementId, { fontSize: parseInt(e.target.value) })}
                          className="w-full accent-primary bg-white/10 h-1 rounded-full appearance-none"
                        />
                      </div>
                      <div className="space-y-3">
                        <div className="flex justify-between text-[10px] font-semibold text-white/40">
                          <span>Letter spacing</span>
                          <span className="text-white">{elements.find(e => e.id === selectedElementId)?.letterSpacing}px</span>
                        </div>
                        <input 
                          type="range" min="-5" max="20" step="0.5"
                          value={elements.find(e => e.id === selectedElementId)?.letterSpacing || 0}
                          onChange={(e) => updateElement(selectedElementId, { letterSpacing: parseFloat(e.target.value) })}
                          className="w-full accent-primary bg-white/10 h-1 rounded-full appearance-none"
                        />
                      </div>
                      <div className="space-y-3">
                        <div className="flex justify-between text-[10px] font-semibold text-white/40">
                          <span>Line height</span>
                          <span className="text-white">{elements.find(e => e.id === selectedElementId)?.lineHeight}</span>
                        </div>
                        <input 
                          type="range" min="0.5" max="3" step="0.1" 
                          value={elements.find(e => e.id === selectedElementId)?.lineHeight || 1.2}
                          onChange={(e) => updateElement(selectedElementId, { lineHeight: parseFloat(e.target.value) })}
                          className="w-full accent-primary bg-white/10 h-1 rounded-full appearance-none"
                        />
                      </div>
                      <Button variant="ghost" className="w-full text-white/60 hover:text-white hover:bg-white/5 text-xs" onClick={() => setSelectedElementId(null)}>
                        Done Editing
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Signature Controller (Shown when a signature element is selected) */}
                {selectedElementId && elements.find(e => e.id === selectedElementId)?.type === 'signature' && (
                  <Card className="border-none shadow-xl bg-slate-900 text-white rounded-2xl overflow-hidden">
                    <CardHeader className="p-6 border-b border-white/10">
                      <CardTitle className="text-sm font-semibold text-primary font-mono flex items-center gap-2">
                        <PenTool className="h-4 w-4" />
                        Signature Controller
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                      <div className="space-y-3">
                        <div className="flex justify-between items-center text-[10px] font-semibold text-white/40">
                          <span>Signature width</span>
                          <span className="text-white font-mono bg-white/10 px-2 py-0.5 rounded">
                            {elements.find(e => e.id === selectedElementId)?.width || 150}px
                          </span>
                        </div>

                        {/* Step buttons & slider */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleAdjustSignatureWidth(selectedElementId, -15)}
                            className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                            title="Shrink (-15px)"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input 
                            type="range" min="60" max="380" 
                            value={elements.find(e => e.id === selectedElementId)?.width || 150}
                            onChange={(e) => {
                              const w = parseInt(e.target.value);
                              const cur = elements.find(item => item.id === selectedElementId);
                              const ratio = (cur?.height || 60) / (cur?.width || 150 || 1);
                              updateElement(selectedElementId, {
                                width: w,
                                height: Math.round(w * ratio)
                              });
                            }}
                            className="w-full accent-primary bg-white/10 h-1.5 rounded-full appearance-none cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => handleAdjustSignatureWidth(selectedElementId, 15)}
                            className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                            title="Enlarge (+15px)"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Quick Presets */}
                        <div className="grid grid-cols-3 gap-1.5 pt-2">
                          <button
                            type="button"
                            onClick={() => handleSetSignaturePreset(selectedElementId, 110)}
                            className={cn(
                              "py-1.5 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer",
                              (elements.find(e => e.id === selectedElementId)?.width || 150) <= 120 
                                ? "bg-primary border-primary text-white" 
                                : "border-white/10 bg-white/5 hover:bg-white/10 text-white/70"
                            )}
                          >
                            Compact (110px)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetSignaturePreset(selectedElementId, 160)}
                            className={cn(
                              "py-1.5 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer",
                              (elements.find(e => e.id === selectedElementId)?.width || 150) > 120 && (elements.find(e => e.id === selectedElementId)?.width || 150) <= 190 
                                ? "bg-primary border-primary text-white" 
                                : "border-white/10 bg-white/5 hover:bg-white/10 text-white/70"
                            )}
                          >
                            Standard (160px)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetSignaturePreset(selectedElementId, 230)}
                            className={cn(
                              "py-1.5 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer",
                              (elements.find(e => e.id === selectedElementId)?.width || 150) > 190 
                                ? "bg-primary border-primary text-white" 
                                : "border-white/10 bg-white/5 hover:bg-white/10 text-white/70"
                            )}
                          >
                            Large (230px)
                          </button>
                        </div>
                      </div>

                      <Button 
                        variant="destructive"
                        className="w-full text-xs h-10 gap-1.5 bg-red-600/90 hover:bg-red-600 text-white cursor-pointer"
                        onClick={() => removeElement(selectedElementId)}
                      >
                        <Trash2 className="h-4 w-4" /> Delete Signature
                      </Button>

                      <Button variant="ghost" className="w-full text-white/60 hover:text-white hover:bg-white/5 text-xs cursor-pointer" onClick={() => setSelectedElementId(null)}>
                        Done Editing
                      </Button>
                    </CardContent>
                  </Card>
                )}

                <Card className="pe-card overflow-hidden">
                  <CardHeader className="border-b border-slate-100">
                    <CardTitle className="text-xs font-semibold text-slate-400">Writing help</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 space-y-3">
                    {fileNotice && (
                      <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs font-semibold">
                        {fileNotice}
                      </div>
                    )}
                    <FormAnswersPrompt tone="light" keys={askableGaps(missingKeys)} onSave={handleSaveGapAnswers} busy={isAiProcessing} />
                    {aiStatusMsg && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                        {aiStatusMsg}
                      </div>
                    )}
                    <Button 
                      className="w-full justify-start" 
                      onClick={handleAiAutoFill}
                      disabled={isAiProcessing}
                    >
                      {isAiProcessing ? <Loader2 className="mr-3 h-5 w-5 animate-spin" /> : <Sparkles className="mr-3 h-5 w-5" />}
                      AI Auto-fill
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full justify-start border-slate-200"
                      onClick={() => setShowSolverDialog(true)}
                      disabled={isAiProcessing}
                    >
                      <Search className="mr-3 h-5 w-5 text-primary" />
                      AI Solver
                    </Button>
                  </CardContent>
                </Card>

                <Dialog open={showSolverDialog} onOpenChange={setShowSolverDialog}>
                  <DialogContent className="max-w-lg rounded-3xl">
                    <DialogHeader>
                      <DialogTitle className="text-xl font-semibold tracking-tight">AI Document Solver</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3 py-2">
                      <p className="text-xs text-slate-500 font-medium">
                        Describe what you want AI to solve or fill on this document using your profile:
                      </p>
                      <Input
                        value={solverQuestion}
                        onChange={(e) => setSolverQuestion(e.target.value)}
                        placeholder="e.g., Fill out all applicant details and answer section B..."
                        className="rounded-xl"
                      />
                    </div>
                    <DialogFooter className="gap-2">
                      <Button variant="outline" className="" onClick={() => setShowSolverDialog(false)}>Cancel</Button>
                      <Button
                        className=""
                        disabled={isAiProcessing || !solverQuestion.trim()}
                        onClick={async () => {
                          const q = solverQuestion.trim();
                          setShowSolverDialog(false);
                          setIsAiProcessing(true);
                          setAiStatusMsg(null);
                          try {
                            const { pageImages, extractedTextLines } = await captureEditorPages();
                            const promptText = `Based on this document, solve the request and fill required blank spaces: ${q}.
User Profile: Name: ${profile?.displayName || ''}, Email: ${profile?.email || ''}, Phone: ${profile?.phone || ''}, Address: ${profile?.address || ''}, Skills: ${profile?.skills?.join(', ') || ''}, Date: ${new Date().toLocaleDateString()}.
${extractedTextLines.length > 0 ? extractedTextLines.join('\n\n') : (baseContent ? `\nDOCUMENT CONTENT:\n${baseContent.slice(0, 6000)}` : '')}
x is percent from the left and y percent from the top of the page where each answer should START, inside the blank space.
Use a signature only if asked, with "type": "signature" and "content": "[Signature]"${profile?.signatureURL ? '' : ' (the user has no saved signature, so never add one)'}.
Return ONLY a JSON array of fields to place on the document canvas:
[{ "id": "s_1", "type": "text", "pageNumber": 1, "x": 25, "y": 40, "content": "Solved Answer", "fontSize": 13 }]`;

                            const parts: any[] = [{ text: promptText }];
                            for (const img of pageImages) {
                              parts.push({ text: `Page ${img.page}:` });
                              parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
                            }

                            const result = await ai.models.generateContent({
                              model: MODELS.hydrogen,
                              contents: [{ role: 'user', parts }],
                              generationConfig: {
                                responseMimeType: "application/json"
                              }
                            });

                            const solvedFields = parseSafeJson(result?.text, []);
                            if (!Array.isArray(solvedFields) || solvedFields.length === 0) {
                              setAiStatusMsg("The AI reader didn't find anything to fill for that request. Try wording it differently, or add text by hand.");
                              setTimeout(() => setAiStatusMsg(null), 8000);
                              return;
                            }

                            const mapped: DocElement[] = solvedFields
                              .filter((f: any) => f && (f.type === 'signature' ? Boolean(profile?.signatureURL) : String(f.content || '').trim()))
                              .map((f: any) => ({
                              ...f,
                              type: (f.type === 'signature' ? 'signature' : 'text') as ('text' | 'signature'),
                              id: Math.random().toString(36).substr(2, 9),
                              pageNumber: Number(f.pageNumber || f.page) || currentPage || 1,
                              x: Math.max(0, Math.min(92, Number(f.x) || 0)),
                              y: Math.max(0, Math.min(96, Number(f.y) || 0)),
                              content: f.type === 'signature' ? (profile?.signatureURL || '') : String(f.content || ''),
                              width: f.type === 'signature' ? 112 : undefined,
                              height: f.type === 'signature' ? 45 : undefined,
                              fontSize: 13,
                              letterSpacing: 0,
                              lineHeight: 1.2,
                              fontWeight: 'normal',
                              fontStyle: 'normal'
                            }));

                            setElements(prev => [...prev, ...mapped]);
                            setAiStatusMsg(`The AI solver placed ${mapped.length} answers. Check each one and drag it into place if needed.`);
                            setTimeout(() => setAiStatusMsg(null), 4000);
                          } catch (err) {
                            console.error("AI Solver error:", err);
                            setAiStatusMsg("AI Solver encountered an error. Please try again.");
                            setTimeout(() => setAiStatusMsg(null), 4000);
                          } finally {
                            setIsAiProcessing(false);
                          }
                        }}
                      >
                        Solve & Fill Spaces
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>

                <Card className="pe-card overflow-hidden">
                  <CardHeader className="border-b border-slate-100">
                    <CardTitle className="text-xs font-semibold text-slate-400">Professional tools</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 space-y-3">
                    <Button variant="outline" className="w-full justify-start border-slate-200" onClick={addText}>
                      <TypeIcon className="mr-3 h-5 w-5 text-primary" />
                      Add Text
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full justify-start border-slate-200 relative group"
                      onClick={() => setIsSignatureModalOpen(true)}
                    >
                      <PenTool className="mr-3 h-5 w-5 text-primary" />
                      Add Signature
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full justify-start border-slate-200 relative group"
                      onClick={() => {
                        if (!baseContent && documentText) setBaseContent(documentText);
                        setShowScanEdit(true);
                      }}
                    >
                      <ScanLine className="mr-3 h-5 w-5 text-primary" />
                      Scan & Edit Text
                    </Button>
                  </CardContent>
                </Card>

                <SignatureManager 
                  isOpen={isSignatureModalOpen}
                  onClose={() => setIsSignatureModalOpen(false)}
                  onConfirm={(sigData) => handleAddSignature(sigData)}
                  savedSignature={profile?.signatureURL}
                  onSaveToProfile={async (sigData) => {
                    if (profile?.uid) {
                      await updateLocalProfileField(profile.uid, { signatureURL: sigData });
                    }
                  }}
                />

                <Dialog open={showScanEdit} onOpenChange={setShowScanEdit}>
                  <DialogContent className="max-w-4xl h-[80vh] flex flex-col p-0 overflow-hidden border-none rounded-2xl shadow-sm">
                    <DialogHeader className="p-8 bg-slate-900 text-white shrink-0">
                       <div className="flex items-center justify-between">
                         <div>
                            <DialogTitle className="text-2xl font-semibold tracking-tight flex items-center gap-2">
                               <ScanLine className="h-6 w-6 text-primary" />
                               Document Scan & Edit
                            </DialogTitle>
                            <p className="text-white/60 font-medium text-sm">Extract textual content and refine it directly. Changes here will update the base document text.</p>
                         </div>
                         <Button variant="ghost" className="text-white/40 hover:text-white" onClick={() => setShowScanEdit(false)}>
                            <X className="h-6 w-6" />
                         </Button>
                       </div>
                    </DialogHeader>
                    <div className="flex-1 p-8 bg-white overflow-hidden flex flex-col gap-6">
                       <div className="flex-1 bg-slate-50 rounded-3xl border-2 border-slate-100 p-6 flex flex-col">
                          <textarea
                            className="flex-1 w-full bg-transparent resize-none focus:outline-none font-mono text-sm leading-relaxed text-slate-700"
                            value={baseContent || ''}
                            onChange={(e) => setBaseContent(e.target.value)}
                            placeholder={imageUrl ? "Pictures have no text layer. Type or paste the text here, or use Sync to Profile to have the AI read it." : "No text found in this document."}
                          />
                       </div>
                       <div className="flex justify-end gap-3 shrink-0">
                          <Button variant="outline" className="" onClick={() => setShowScanEdit(false)}>Discard</Button>
                          <Button className="" onClick={() => setShowScanEdit(false)}>Apply Changes</Button>
                       </div>
                    </div>
                  </DialogContent>
                </Dialog>

                <Card className="border-none shadow-sm bg-slate-900 text-white rounded-3xl overflow-hidden">
                  <CardHeader className="border-b border-white/10">
                    <CardTitle className="text-xs font-semibold text-white/40">Document info</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 text-sm space-y-3 font-medium">
                    <div className="flex justify-between">
                      <span className="text-white/40">Name</span>
                      <span className="truncate max-w-[120px]">{file.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/40">Size</span>
                      <span>{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/40">Pages</span>
                      <span>{numPages}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}
      <SpreadsheetViewer
        isOpen={!!sheetDoc}
        onClose={() => setSheetDoc(null)}
        document={sheetDoc}
        profile={profile}
        autoFill
        canSave={false}
      />
      <WordDocumentViewer
        isOpen={!!wordDoc}
        onClose={() => setWordDoc(null)}
        document={wordDoc}
        profile={profile}
        autoFill
        canSave={false}
      />
    </div>
  );
}
