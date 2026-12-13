import React, { useState, useRef, useEffect } from 'react';
import { UserProfile } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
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
import { PDFDocument, rgb } from 'pdf-lib';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { cn } from '@/lib/utils';
import { parseSafeJson } from '@/lib/aiUtils';
import { DocumentGenerator } from './DocumentGenerator';
import { SignatureManager } from './SignatureManager';
import { ai, MODELS } from '@/lib/gemini';
import { motion, AnimatePresence } from 'motion/react';
import { getGeneratedDocs, GeneratedDoc as DocHistory, deleteGeneratedDoc, updateGeneratedDoc, saveGeneratedDoc } from '@/lib/documentStorage';
import { DocumentPreviewer } from './DocumentPreviewer';
import { extractProfileDetails } from '@/services/gemini';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { updateLocalProfileField } from '@/lib/profileStorage';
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
    <div className="relative bg-white shadow-sm rounded-xl overflow-hidden mb-6 border border-slate-700">
      <div className="absolute top-3 left-3 z-30 bg-slate-900/80 backdrop-blur-md text-white px-3 py-1 rounded-full text-xs font-semibold tracking-wide uppercase">
        Page {pageNum}
      </div>
      <canvas ref={canvasRef} className="max-w-full h-auto block" />

      {/* Element Overlays for this page */}
      {elements.map((el) => {
        const isSelected = selectedElementId === el.id;
        const isDragging = draggingElementId === el.id;
        const isResizing = resizingElementId === el.id;

        return (
          <div
            key={el.id}
            onClick={(e) => {
              e.stopPropagation();
              onSelectElement(el.id);
            }}
            style={{
              position: 'absolute',
              left: `${el.x}%`,
              top: `${el.y}%`,
              zIndex: isSelected ? 40 : 20,
              touchAction: 'none'
            }}
            className={cn(
              "group select-none transition-shadow",
              isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-white shadow-xl rounded-lg" : "hover:ring-1 hover:ring-primary/50 rounded-lg",
              isDragging && "opacity-90 cursor-grabbing shadow-sm ring-primary",
              isResizing && "ring-primary shadow-sm"
            )}
          >
            {el.type === 'text' ? (
              <div className="relative bg-white/95 backdrop-blur-xs rounded-lg border border-primary/20 shadow-sm min-w-[60px] overflow-visible">
                <div
                  onPointerDown={(e) => onStartDrag(e, el)}
                  className="flex items-center justify-between px-2 py-0.5 bg-primary/10 hover:bg-primary/20 text-primary border-b border-primary/15 rounded-t-lg cursor-grab active:cursor-grabbing select-none"
                  title="Click & drag to move text"
                >
                  <span className="flex items-center gap-1 text-[10px] font-bold">
                    <GripHorizontal className="h-3 w-3" />
                    <span>Text Box</span>
                  </span>
                  <span className="text-[9px] opacity-60 font-mono">Move</span>
                </div>

                <div className="p-1">
                  <input 
                    value={el.content}
                    onChange={(e) => onUpdateElement(el.id, { content: e.target.value })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectElement(el.id);
                    }}
                    style={{
                      fontSize: `${el.fontSize || 14}px`,
                      fontWeight: el.fontWeight || 'normal',
                      fontStyle: el.fontStyle || 'normal',
                      letterSpacing: `${el.letterSpacing || 0}px`,
                      lineHeight: el.lineHeight || 1.2,
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: 'black',
                      fontFamily: 'inherit',
                      width: 'auto',
                      minWidth: '40px'
                    }}
                    className="focus:bg-primary/5 p-1 rounded transition-colors text-slate-900 block"
                  />
                </div>

                <div
                  className={cn(
                    "absolute -top-3 -right-3 z-50 transition-all",
                    isSelected ? "opacity-100 pointer-events-auto" : "opacity-0 group-hover:opacity-100 pointer-events-auto"
                  )}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onRemoveElement(el.id); }}
                    className="h-6 w-6 rounded-full bg-red-600 hover:bg-red-700 active:scale-90 text-white flex items-center justify-center shadow-lg border-2 border-white transition-transform hover:scale-110 cursor-pointer"
                    title="Delete text element"
                  >
                    <X className="h-3.5 w-3.5 stroke-[2.5]" />
                  </button>
                </div>
              </div>
            ) : (
              <div 
                className="relative group/sig"
                onPointerDown={(e) => onStartDrag(e, el)}
                style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                title="Click & drag to move signature"
              >
                <img 
                  src={el.content} 
                  alt="Signature" 
                  draggable={false}
                  style={{ width: el.width || 150, height: el.height || 60 }}
                  className="object-contain pointer-events-none select-none block"
                />

                {isSelected && (
                  <div 
                    className="absolute -top-10 left-1/2 -translate-x-1/2 bg-slate-950/95 text-white backdrop-blur-md px-2 py-1 rounded-xl shadow-sm border border-white/20 flex items-center gap-1.5 z-50 whitespace-nowrap"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-[10px] font-mono text-white/60 pl-1">{el.width || 150}px</span>
                    <button
                      type="button"
                      onClick={() => onAdjustSignatureWidth(el.id, -20)}
                      className="h-5 w-5 rounded hover:bg-white/25 active:scale-90 flex items-center justify-center text-white cursor-pointer"
                      title="Shrink (-20px)"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAdjustSignatureWidth(el.id, 20)}
                      className="h-5 w-5 rounded hover:bg-white/25 active:scale-90 flex items-center justify-center text-white cursor-pointer"
                      title="Enlarge (+20px)"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <div className="h-3 w-[1px] bg-white/20 mx-0.5" />
                    <button
                      type="button"
                      onClick={() => onSetSignaturePreset(el.id, 110)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors",
                        (el.width || 150) <= 120 ? "bg-primary text-white" : "hover:bg-white/20 text-white/70"
                      )}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetSignaturePreset(el.id, 160)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors",
                        (el.width || 150) > 120 && (el.width || 150) <= 190 ? "bg-primary text-white" : "hover:bg-white/20 text-white/70"
                      )}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetSignaturePreset(el.id, 230)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors",
                        (el.width || 150) > 190 ? "bg-primary text-white" : "hover:bg-white/20 text-white/70"
                      )}
                    >
                      L
                    </button>
                  </div>
                )}

                {isSelected && (
                  <div
                    onPointerDown={(e) => onStartResize(e, el)}
                    className="absolute -bottom-2.5 -right-2.5 h-6 w-6 rounded-full bg-primary hover:bg-primary/90 text-white shadow-xl border-2 border-white flex items-center justify-center cursor-se-resize z-50 transition-transform hover:scale-125 active:scale-95"
                    title="Click and drag to resize signature"
                  >
                    <Move className="h-3 w-3 stroke-[2.5] rotate-45" />
                  </div>
                )}

                <div
                  className={cn(
                    "absolute -top-3 -right-3 z-50 transition-all",
                    isSelected ? "opacity-100 pointer-events-auto" : "opacity-0 group-hover:opacity-100 pointer-events-auto"
                  )}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onRemoveElement(el.id); }}
                    className="h-6 w-6 rounded-full bg-red-600 hover:bg-red-700 active:scale-90 text-white flex items-center justify-center shadow-lg border-2 border-white transition-transform hover:scale-110 cursor-pointer"
                    title="Delete signature"
                  >
                    <X className="h-3.5 w-3.5 stroke-[2.5]" />
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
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
  const [extractedProfile, setExtractedProfile] = useState<any>(null);
  const [showExtractionConfirm, setShowExtractionConfirm] = useState(false);

  useEffect(() => {
    if (view === 'vault' && profile?.uid) {
      loadVault();
    }
  }, [view, profile?.uid]);

  const handleApplyExtraction = async () => {
    if (!profile?.uid || !extractedProfile) return;
    setLoading(true);
    try {
      const userRef = doc(db, 'users', profile.uid);
      await updateDoc(userRef, {
        experience: extractedProfile.experience || profile.experience,
        education: extractedProfile.education || profile.education,
        skills: [...new Set([...(profile.skills || []), ...(extractedProfile.skills || [])])],
        updatedAt: new Date().toISOString()
      });
      setShowExtractionConfirm(false);
      setExtractedProfile(null);
      // Reload page or show success
      window.location.reload(); 
    } catch (error) {
      console.error("Failed to update profile from extraction:", error);
    } finally {
      setLoading(false);
    }
  };

  const startExtraction = async () => {
    let textToParse = baseContent || '';
    if (!textToParse && pdfDoc) {
      // If it's a PDF, we might need a way to get all text. 
      // Mammoth/XLSX already put text in baseContent. 
      // For PDF, we can try to extract text using a loop if possible, or just use what's visible.
      // For now, let's assume if baseContent is empty, we try to gather from elements if AI fill was used.
    }
    
    if (!textToParse) {
      alert("No extractable text found in this document. Please use a file that contains textual data (Word, Text, or AI-Processed Image).");
      return;
    }

    setIsExtracting(true);
    try {
      const result = await extractProfileDetails(textToParse);
      if (result) {
        setExtractedProfile(result);
        setShowExtractionConfirm(true);
      }
    } catch (e) {
      console.error("Extraction failed:", e);
    } finally {
      setIsExtracting(false);
    }
  };

  // Automatically trigger extraction suggestion if profile is empty
  useEffect(() => {
    if (profile && (profile.experience?.length === 0 || !profile.professionalSummary) && baseContent && view === 'editor' && !isExtracting && !extractedProfile) {
       // Only if we haven't offered yet in this session
       const hasOffered = sessionStorage.getItem('extraction_offered');
       if (!hasOffered) {
         sessionStorage.setItem('extraction_offered', 'true');
         setTimeout(() => {
            if (confirm("I noticed your professional profile is mostly empty. Would you like AI to extract your details from this document and automatically fill your Career Vault?")) {
              startExtraction();
            }
         }, 2000);
       }
    }
  }, [profile, baseContent, view]);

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

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setLoading(true);
    setPdfDoc(null);
    setImageUrl(null);
    setBaseContent(null);
    setNumPages(0);
    setElements([]); 

    try {
      if (selectedFile.type === 'application/pdf') {
        const arrayBuffer = await selectedFile.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ 
          data: arrayBuffer,
          cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/cmaps/',
          cMapPacked: true,
        });
        const pdf = await loadingTask.promise;
        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        setCurrentPage(1);
      } else if (selectedFile.type.startsWith('image/')) {
        const url = URL.createObjectURL(selectedFile);
        setImageUrl(url);
        setNumPages(1);
        setCurrentPage(1);
      } else if (selectedFile.type === 'text/plain') {
        const text = await selectedFile.text();
        addTextElement(text);
      } else if (selectedFile.name.endsWith('.docx') || selectedFile.name.endsWith('.doc')) {
        const arrayBuffer = await selectedFile.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        addTextElement(result.value);
      } else if (selectedFile.name.endsWith('.xlsx') || selectedFile.name.endsWith('.xls')) {
        const arrayBuffer = await selectedFile.arrayBuffer();
        const workbook = XLSX.read(arrayBuffer);
        let extractedText = '';
        workbook.SheetNames.forEach(sheetName => {
          const worksheet = workbook.Sheets[sheetName];
          extractedText += `Sheet: ${sheetName}\n`;
          extractedText += XLSX.utils.sheet_to_txt(worksheet) + '\n\n';
        });
        addTextElement(extractedText);
      } else {
        // Fallback for other files: try as text
        try {
          const text = await selectedFile.text();
          addTextElement(text);
        } catch (e) {
          console.error("Unsupported file format for rendering", e);
        }
      }
    } catch (error) {
      console.error("File Load Error:", error);
    } finally {
      setLoading(false);
    }
  };



  const captureEditorPages = async (): Promise<{
    pageImages: Array<{ page: number; data: string; mimeType: string }>;
    extractedTextLines: string[];
    localLabelCandidates: Array<{ page: number; text: string; x: number; y: number; widthPct: number }>;
  }> => {
    const pageImages: Array<{ page: number; data: string; mimeType: string }> = [];
    const extractedTextLines: string[] = [];
    const localLabelCandidates: Array<{ page: number; text: string; x: number; y: number; widthPct: number }> = [];

    if (pdfDoc) {
      const canvases = editorRef.current?.querySelectorAll('canvas') || [];
      const pagesToScan = Math.min(numPages || pdfDoc.numPages || 1, 5);
      for (let p = 1; p <= pagesToScan; p++) {
        let imgBase64 = '';
        const domCanvas = canvases[p - 1] as HTMLCanvasElement | undefined;
        if (domCanvas && domCanvas.width > 0 && domCanvas.height > 0) {
          imgBase64 = domCanvas.toDataURL('image/jpeg', 0.85).split(',')[1];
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
            localLabelCandidates.push({ page: p, text: str, x: xPct, y: yPct, widthPct });
          }
          if (pageLines.length > 0) {
            extractedTextLines.push(`PAGE ${p} TEXT COORDINATES:\n${pageLines.slice(0, 120).join('\n')}`);
          }
        } catch (err) {
          console.warn(`PDF page ${p} extraction notice:`, err);
        }
        if (imgBase64) {
          pageImages.push({ page: p, data: imgBase64, mimeType: 'image/jpeg' });
        }
      }
    } else if (imageUrl) {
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

    return { pageImages, extractedTextLines, localLabelCandidates };
  };

  const handleAiAutoFill = async () => {
    setIsAiProcessing(true);
    setAiStatusMsg(null);

    try {
      const { pageImages, extractedTextLines, localLabelCandidates } = await captureEditorPages();
      const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const profileName = profile?.displayName || '';
      const profileEmail = profile?.email || '';
      const profilePhone = profile?.phone || '';
      const profileAddress = profile?.address || '';
      const profileJobTitle = profile?.experience?.[0]?.position || '';
      const profileCompany = profile?.experience?.[0]?.company || '';
      const profileNationality = profile?.nationality || '';
      const profileDob = profile?.dateOfBirth || '';
      const profileSkills = profile?.skills?.join(', ') || '';

      const prompt = `You are a precision document form-filling AI engine.
Inspect the document${pageImages.length > 0 ? ' page image(s)' : ''}${extractedTextLines.length > 0 ? ' and PDF label coordinates' : ''} and detect EVERY blank space, underline (_____), box, or signature line that should be filled using the user's profile.

CRITICAL COORDINATE RULES:
- Return exact percentage coordinates (x: 0-100 from left, y: 0-100 from top) placing each value DIRECTLY INSIDE the blank space / on the blank line — NEVER on top of printed label text.
- If a label is "Name: _______", place the value to the right of "Name:" at the same y%.

USER PROFILE:
- Full Name: "${profileName}"
- Email: "${profileEmail}"
- Phone: "${profilePhone}"
- Address: "${profileAddress}"
- Job Title: "${profileJobTitle}"
- Company: "${profileCompany}"
- Nationality: "${profileNationality}"
- Date of Birth: "${profileDob}"
- Skills: "${profileSkills}"
- Today's Date: "${todayStr}"
- Has Saved Signature: ${profile?.signatureURL ? 'YES' : 'NO'}

${extractedTextLines.length > 0 ? extractedTextLines.join('\n\n') : (baseContent ? `DOCUMENT CONTENT:\n${baseContent.slice(0, 6000)}` : '')}

Return ONLY a valid JSON array:
[{ "id": "f_1", "type": "text", "pageNumber": 1, "x": 28, "y": 32, "content": "${profileName || 'Applicant'}", "fontSize": 13 }]`;

      const parts: any[] = [{ text: prompt }];
      for (const img of pageImages) {
        parts.push({ text: `Document Page ${img.page}:` });
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }

      let detectedFields: any[] = [];
      try {
        const result = await ai.models.generateContent({
          model: MODELS.hydrogen,
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        });
        detectedFields = parseSafeJson(result?.text, []);
      } catch (err) {
        console.warn("AI Auto-fill model error, checking coordinate matcher:", err);
      }

      if ((!Array.isArray(detectedFields) || detectedFields.length === 0) && localLabelCandidates.length > 0) {
        const rules: Array<{ regex: RegExp; key: string; value: string; type: 'text' | 'signature' }> = [
          { regex: /\b(full\s*name|employee\s*name|candidate\s*name|applicant\s*name|name)\b/i, key: 'name', value: profileName, type: 'text' },
          { regex: /\b(e-?mail)\b/i, key: 'email', value: profileEmail, type: 'text' },
          { regex: /\b(phone|mobile|tel|contact)\b/i, key: 'phone', value: profilePhone, type: 'text' },
          { regex: /\b(address|residence)\b/i, key: 'address', value: profileAddress, type: 'text' },
          { regex: /\b(nationality|citizenship)\b/i, key: 'nationality', value: profileNationality, type: 'text' },
          { regex: /\b(date\s*of\s*birth|dob)\b/i, key: 'dob', value: profileDob, type: 'text' },
          { regex: /\b(position|job\s*title|designation|role)\b/i, key: 'title', value: profileJobTitle, type: 'text' },
          { regex: /\b(company|employer)\b/i, key: 'company', value: profileCompany, type: 'text' },
          { regex: /\b(signature|sign\s*here|signed\s*by)\b/i, key: 'sig', value: profile?.signatureURL || profileName, type: profile?.signatureURL ? 'signature' : 'text' },
          { regex: /\b(date)\b/i, key: 'date', value: todayStr, type: 'text' }
        ];
        const seen = new Set<string>();
        const localFields: any[] = [];
        for (const item of localLabelCandidates) {
          for (const rule of rules) {
            if (!rule.value) continue;
            const k = `${rule.key}_${item.page}`;
            if (!seen.has(k) && rule.regex.test(item.text)) {
              seen.add(k);
              localFields.push({
                id: `local_${localFields.length + 1}`,
                type: rule.type,
                pageNumber: item.page,
                x: Math.min(82, item.x + item.widthPct + 2),
                y: Math.max(3, item.y - 1.5),
                content: rule.value,
                fontSize: 13
              });
              break;
            }
          }
        }
        detectedFields = localFields;
      }

      if (!Array.isArray(detectedFields) || detectedFields.length === 0) {
        detectedFields = [
          profileName && { id: 'fill_1', type: 'text', pageNumber: 1, x: 25, y: 28, content: profileName, fontSize: 13 },
          profileEmail && { id: 'fill_2', type: 'text', pageNumber: 1, x: 25, y: 38, content: profileEmail, fontSize: 13 },
          profilePhone && { id: 'fill_3', type: 'text', pageNumber: 1, x: 25, y: 48, content: profilePhone, fontSize: 13 },
          profileAddress && { id: 'fill_4', type: 'text', pageNumber: 1, x: 25, y: 58, content: profileAddress, fontSize: 13 },
          { id: 'fill_5', type: 'text', pageNumber: 1, x: 65, y: 82, content: todayStr, fontSize: 13 }
        ].filter(Boolean);
        if (profile?.signatureURL) {
          detectedFields.push({ id: 'fill_sig', type: 'signature', pageNumber: 1, x: 25, y: 80, content: profile.signatureURL, width: 140, height: 55 });
        }
      }

      const mapped: DocElement[] = detectedFields
        .filter((f: any) => f && (f.type === 'signature' || String(f.content || '').trim().length > 0))
        .map((f: any) => {
          const isSig = f.type === 'signature' && Boolean(profile?.signatureURL);
          return {
            ...f,
            type: (isSig ? 'signature' : 'text') as ('text' | 'signature'),
            id: Math.random().toString(36).substr(2, 9),
            pageNumber: Number(f.pageNumber || f.page) || currentPage || 1,
            x: Math.max(2, Math.min(92, Number(f.x) || 25)),
            y: Math.max(2, Math.min(95, Number(f.y) || 40)),
            content: isSig ? (profile?.signatureURL || '') : String(f.content === '[Signature]' ? (profileName || 'Signed') : (f.content || '')),
            width: isSig ? (f.width || 140) : undefined,
            height: isSig ? (f.height || 55) : undefined,
            fontSize: f.fontSize || 13,
            letterSpacing: 0,
            lineHeight: 1.2,
            fontWeight: f.type === 'signature' && !isSig ? 'bold' : 'normal',
            fontStyle: f.type === 'signature' && !isSig ? 'italic' : 'normal'
          };
        });

      setElements(prev => [...prev, ...mapped]);
      setAiStatusMsg(`Filled ${mapped.length} document spaces from your profile.`);
      setTimeout(() => setAiStatusMsg(null), 4000);
    } catch (error) {
      console.error("AI Auto-fill Error:", error);
      setAiStatusMsg("Auto-fill could not read document spaces. You can still add fields manually.");
      setTimeout(() => setAiStatusMsg(null), 4000);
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

    const container = editorRef.current;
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

  const handleDownload = async () => {
    if (!editorRef.current || !file) return;
    setIsDownloading(true);
    try {
      const canvas = await html2canvas(editorRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff'
      });
      const imgData = canvas.toDataURL('image/png', 1.0);
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`Edited_${file.name.split('.')[0]}.pdf`);
    } catch (error) {
      console.error("Download failed:", error);
      alert("Failed to export document. Your browser might be blocking canvas operations.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSaveToVault = async () => {
    if (!profile?.uid || !file) return;
    setIsSavingToVault(true);
    try {
      // Capture a visual representation for the content field 
      // In a real app we might store the JSON state (elements) but for simplicity 
      // we'll store a note that it's a signed/edited document and use content for text if available
      const content = baseContent || `Document with ${elements.length} interactive elements added.`;
      
      await saveGeneratedDoc(profile.uid, {
        type: 'resume', // Default to resume for file imports, or based on filename
        title: `Edited: ${file.name}`,
        content: content,
        params: {
          originalName: file.name,
          elements: elements, // Store the overlays
          isEditedImport: true
        }
      });
      alert("Document with all edits successfully saved to your Career Vault.");
      setView('vault');
    } catch (error) {
      console.error("Save to vault failed:", error);
      alert("System Error: Unable to save edited document to vault.");
    } finally {
      setIsSavingToVault(false);
    }
  };

  return (
    <div className="space-y-8" data-pwa-editor={view === 'editor' ? '' : undefined}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">Document Vault</h1>
          <p className="text-slate-500 text-lg">Generate, store, and manage your professional credentials.</p>
        </div>
        <div className="flex flex-wrap gap-1 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 w-fit max-w-full">
          <Button 
            variant={view === 'generator' ? 'secondary' : 'ghost'} 
            className={cn("rounded-xl font-bold px-3 sm:px-6", view === 'generator' && "bg-white text-slate-900 shadow-sm")}
            onClick={() => setView('generator')}
          >
            <Sparkles className="mr-2 h-4 w-4 text-primary" />
            AI Generator
          </Button>
          <Button 
            variant={view === 'vault' ? 'secondary' : 'ghost'} 
            className={cn("rounded-xl font-bold px-3 sm:px-6 border-2 border-transparent", view === 'vault' && "bg-white text-slate-900 shadow-sm border-primary/20")}
            onClick={() => {
              setView('vault');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Database className="mr-2 h-4 w-4 text-primary" />
            Active Vault
          </Button>
          <Button 
            variant={view === 'editor' ? 'secondary' : 'ghost'} 
            className={cn("rounded-xl font-bold px-3 sm:px-6", view === 'editor' && "bg-white text-slate-900 shadow-sm")}
            onClick={() => setView('editor')}
          >
            <FileText className="mr-2 h-4 w-4 text-primary" />
            Editor
          </Button>
        </div>
      </div>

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
                <h2 className="font-display text-3xl font-semibold tracking-tight">Document Vault</h2>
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
            <Card className="border-none shadow-[0_32px_64px_-16px_rgba(0,0,0,0.05)] flex flex-col items-center justify-center p-24 text-center bg-white rounded-2xl">
              <div className="bg-slate-50 p-12 rounded-3xl mb-10 shadow-inner border border-slate-100 relative group overflow-hidden">
                <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                <Database className="h-20 w-20 text-primary/30 relative z-10" />
              </div>
              <CardTitle className="mb-4 text-4xl font-semibold tracking-tight text-slate-900">Your Vault is Empty</CardTitle>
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
                  className="bg-white p-8 rounded-2xl shadow-[0_20px_40px_-12px_rgba(0,0,0,0.05)] border border-slate-100 group relative flex flex-col h-full"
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
                      <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                        <Calendar className="h-3 w-3" />
                        {doc.createdAt instanceof Date ? doc.createdAt.toLocaleDateString() : 'Just now'}
                      </div>
                      <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400">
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
                      className="flex-1 h-14 rounded-2xl font-semibold text-sm tracking-tight shadow-xl shadow-primary/10"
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
                      className="rounded-2xl border-slate-200 h-14 px-6 shrink-0 hover:bg-red-500 hover:text-white hover:border-red-500 transition-all group/del active:scale-95 shadow-sm"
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
                  accept=".pdf,image/*,.txt,.doc,.docx,.xls,.xlsx"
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
                  className="rounded-xl font-bold px-6 bg-slate-900 hover:bg-slate-800" 
                  onClick={handleDownload}
                >
                  {isDownloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                  Download PDF
                </Button>

                <Button 
                  disabled={!file || isSavingToVault} 
                  className="rounded-xl font-bold px-6 bg-primary shadow-lg shadow-primary/20" 
                  onClick={handleSaveToVault}
                >
                  {isSavingToVault ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Save to Vault
                </Button>
                
                {baseContent && (
                  <Button 
                    variant="outline"
                    className="rounded-xl border-primary/20 bg-primary/5 text-primary font-bold px-6 hover:bg-primary/10"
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
                  <DialogTitle className="text-2xl font-semibold tracking-tight">Review Extracted Data</DialogTitle>
                </DialogHeader>
                <div className="space-y-6 py-4 max-h-[60vh] overflow-y-auto pr-2">
                  <p className="text-slate-500 font-medium">We've extracted the following details from your document. Would you like to update your profile with this information? <span className="text-red-500 font-bold">Existing experience and education will be replaced.</span></p>
                  
                  {extractedProfile?.experience?.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-primary">Experience</h4>
                      {extractedProfile.experience.map((exp: any, i: number) => (
                        <div key={i} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 italic text-sm">
                          <span className="font-bold text-slate-900 not-italic">{exp.position}</span> at {exp.company}
                        </div>
                      ))}
                    </div>
                  )}

                  {extractedProfile?.skills?.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-primary">Skills Detected</h4>
                      <div className="flex flex-wrap gap-2">
                        {extractedProfile.skills.map((skill: string, i: number) => (
                          <span key={i} className="px-3 py-1 rounded-full bg-blue-50 text-blue-600 text-xs font-bold border border-blue-100">
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <DialogFooter className="gap-2">
                  <Button variant="outline" className="rounded-xl font-bold" onClick={() => setShowExtractionConfirm(false)}>Cancel</Button>
                  <Button className="rounded-xl font-bold px-8 shadow-lg shadow-primary/20" onClick={handleApplyExtraction}>Apply to My Profile</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {!file ? (
              <Card className="border-none shadow-sm flex flex-col items-center justify-center p-24 text-center bg-white rounded-2xl">
                <div className="bg-slate-50 p-10 rounded-2xl mb-8 shadow-inner border border-slate-100">
                  <FileText className="h-16 w-16 text-primary/40" />
                </div>
                <CardTitle className="mb-4 text-3xl font-semibold tracking-tight">No Document Ready</CardTitle>
                <CardDescription className="max-w-sm mx-auto mb-10 text-lg leading-relaxed">
                  Import a PDF, Image, Word, or Text document to start your professional workflow. Use AI to detect fields and automate your paperwork.
                </CardDescription>
                <label 
                  htmlFor="document-upload" 
                  className="inline-flex items-center justify-center rounded-2xl bg-primary text-primary-foreground px-12 py-4 text-lg font-bold hover:bg-primary/90 cursor-pointer transition-all shadow-xl shadow-primary/20 active:scale-95"
                >
                  Select File
                </label>
              </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <Card className="lg:col-span-9 overflow-hidden bg-slate-900 flex flex-col items-center p-6 rounded-2xl shadow-sm border-none min-h-[85vh]">
                <div className="w-full flex items-center justify-between mb-6 text-white/70">
                  <div className="flex items-center gap-4 bg-white/5 p-2 px-4 rounded-2xl border border-white/10">
                    <FileText className="h-4 w-4 text-primary" />
                    <span className="text-sm font-semibold tracking-wide uppercase text-white">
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
                      <span className="text-[10px] font-semibold w-14 text-center uppercase tracking-wide text-white">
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
                        <div className="relative bg-white shadow-sm rounded-xl overflow-hidden mb-6 border border-slate-700">
                          <img src={imageUrl} alt="Uploaded document" className="max-w-full h-auto block" />
                          {elements.map((el) => {
                            const isSelected = selectedElementId === el.id;
                            const isDragging = draggingElementId === el.id;
                            const isResizing = resizingElementId === el.id;

                            return (
                              <div
                                key={el.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedElementId(el.id);
                                }}
                                style={{
                                  position: 'absolute',
                                  left: `${el.x}%`,
                                  top: `${el.y}%`,
                                  zIndex: isSelected ? 40 : 20,
                                  touchAction: 'none'
                                }}
                                className={cn(
                                  "group select-none transition-shadow",
                                  isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-white shadow-xl rounded-lg" : "hover:ring-1 hover:ring-primary/50 rounded-lg",
                                  isDragging && "opacity-90 cursor-grabbing shadow-sm ring-primary",
                                  isResizing && "ring-primary shadow-sm"
                                )}
                              >
                                {el.type === 'text' ? (
                                  <div className="relative bg-white/95 backdrop-blur-xs rounded-lg border border-primary/20 shadow-sm min-w-[60px] overflow-visible">
                                    <div
                                      onPointerDown={(e) => handleStartDrag(e, el)}
                                      className="flex items-center justify-between px-2 py-0.5 bg-primary/10 hover:bg-primary/20 text-primary border-b border-primary/15 rounded-t-lg cursor-grab active:cursor-grabbing select-none"
                                      title="Click & drag to move text"
                                    >
                                      <span className="flex items-center gap-1 text-[10px] font-bold">
                                        <GripHorizontal className="h-3 w-3" />
                                        <span>Text Box</span>
                                      </span>
                                      <span className="text-[9px] opacity-60 font-mono">Move</span>
                                    </div>
                                    <div className="p-1">
                                      <input 
                                        value={el.content}
                                        onChange={(e) => updateElement(el.id, { content: e.target.value })}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedElementId(el.id);
                                        }}
                                        style={{
                                          fontSize: `${el.fontSize || 14}px`,
                                          fontWeight: el.fontWeight || 'normal',
                                          fontStyle: el.fontStyle || 'normal',
                                          letterSpacing: `${el.letterSpacing || 0}px`,
                                          lineHeight: el.lineHeight || 1.2,
                                          background: 'transparent',
                                          border: 'none',
                                          outline: 'none',
                                          color: 'black',
                                          fontFamily: 'inherit',
                                          width: 'auto',
                                          minWidth: '40px'
                                        }}
                                        className="focus:bg-primary/5 p-1 rounded transition-colors text-slate-900 block"
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <div 
                                    className="relative group/sig"
                                    onPointerDown={(e) => handleStartDrag(e, el)}
                                    style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                                  >
                                    <img 
                                      src={el.content} 
                                      alt="Signature" 
                                      draggable={false}
                                      style={{ width: el.width || 150, height: el.height || 60 }}
                                      className="object-contain pointer-events-none select-none block"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : baseContent || elements.length > 0 ? (
                        <div 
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
                          {elements.map((el) => {
                            const isSelected = selectedElementId === el.id;
                            const isDragging = draggingElementId === el.id;
                            return (
                              <div
                                key={el.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedElementId(el.id);
                                }}
                                style={{
                                  position: 'absolute',
                                  left: `${el.x}%`,
                                  top: `${el.y}%`,
                                  zIndex: isSelected ? 40 : 20,
                                  touchAction: 'none'
                                }}
                                className={cn(
                                  "group select-none transition-shadow",
                                  isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-white shadow-xl rounded-lg" : "hover:ring-1 hover:ring-primary/50 rounded-lg",
                                  isDragging && "opacity-90 cursor-grabbing shadow-sm ring-primary"
                                )}
                              >
                                {el.type === 'text' ? (
                                  <div className="relative bg-white/95 rounded-lg border border-primary/20 shadow-sm min-w-[60px] overflow-visible">
                                    <div
                                      onPointerDown={(e) => handleStartDrag(e, el)}
                                      className="flex items-center justify-between px-2 py-0.5 bg-primary/10 hover:bg-primary/20 text-primary border-b border-primary/15 rounded-t-lg cursor-grab active:cursor-grabbing select-none"
                                    >
                                      <span className="flex items-center gap-1 text-[10px] font-bold">
                                        <GripHorizontal className="h-3 w-3" />
                                        <span>Field</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); removeElement(el.id); }}
                                        className="text-red-500 hover:text-red-700"
                                        title="Remove"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>
                                    <div className="p-1">
                                      <input
                                        value={el.content}
                                        onChange={(e) => updateElement(el.id, { content: e.target.value })}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        style={{
                                          fontSize: `${el.fontSize || 13}px`,
                                          fontWeight: el.fontWeight || 'normal',
                                          fontStyle: el.fontStyle || 'normal',
                                          letterSpacing: `${el.letterSpacing || 0}px`,
                                          lineHeight: el.lineHeight || 1.2,
                                          background: 'transparent',
                                          border: 'none',
                                          outline: 'none',
                                          color: 'black',
                                          width: `${Math.max(10, Math.min(44, (el.content?.length || 6) + 2))}ch`
                                        }}
                                        className="p-0.5 rounded text-slate-900 block"
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <div
                                    className="relative group/sig"
                                    onPointerDown={(e) => handleStartDrag(e, el)}
                                    style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                                  >
                                    <img
                                      src={el.content}
                                      alt="Signature"
                                      draggable={false}
                                      style={{ width: el.width || 150, height: el.height || 60 }}
                                      className="object-contain pointer-events-none select-none block"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-12 text-slate-400 font-bold uppercase tracking-wide text-xs flex flex-col items-center gap-4">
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
                      <CardTitle className="text-sm font-semibold uppercase tracking-wide text-primary font-mono flex items-center gap-2">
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
                          className="rounded-xl font-semibold text-xs h-10"
                          onClick={() => removeElement(selectedElementId)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="space-y-3">
                        <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide text-white/40">
                          <span>Font Size</span>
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
                        <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide text-white/40">
                          <span>Letter Spacing</span>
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
                        <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wide text-white/40">
                          <span>Line Height</span>
                          <span className="text-white">{elements.find(e => e.id === selectedElementId)?.lineHeight}</span>
                        </div>
                        <input 
                          type="range" min="0.5" max="3" step="0.1" 
                          value={elements.find(e => e.id === selectedElementId)?.lineHeight || 1.2}
                          onChange={(e) => updateElement(selectedElementId, { lineHeight: parseFloat(e.target.value) })}
                          className="w-full accent-primary bg-white/10 h-1 rounded-full appearance-none"
                        />
                      </div>
                      <Button variant="ghost" className="w-full text-white/60 hover:text-white hover:bg-white/5 rounded-xl text-xs font-semibold uppercase tracking-wide" onClick={() => setSelectedElementId(null)}>
                        Done Editing
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Signature Controller (Shown when a signature element is selected) */}
                {selectedElementId && elements.find(e => e.id === selectedElementId)?.type === 'signature' && (
                  <Card className="border-none shadow-xl bg-slate-900 text-white rounded-2xl overflow-hidden">
                    <CardHeader className="p-6 border-b border-white/10">
                      <CardTitle className="text-sm font-semibold uppercase tracking-wide text-primary font-mono flex items-center gap-2">
                        <PenTool className="h-4 w-4" />
                        Signature Controller
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                      <div className="space-y-3">
                        <div className="flex justify-between items-center text-[10px] font-semibold uppercase tracking-wide text-white/40">
                          <span>Signature Width</span>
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
                        className="w-full rounded-xl font-bold text-xs h-10 gap-1.5 bg-red-600/90 hover:bg-red-600 text-white cursor-pointer"
                        onClick={() => removeElement(selectedElementId)}
                      >
                        <Trash2 className="h-4 w-4" /> Delete Signature
                      </Button>

                      <Button variant="ghost" className="w-full text-white/60 hover:text-white hover:bg-white/5 rounded-xl text-xs font-semibold uppercase tracking-wide cursor-pointer" onClick={() => setSelectedElementId(null)}>
                        Done Editing
                      </Button>
                    </CardContent>
                  </Card>
                )}

                <Card className="border-none shadow-sm bg-white rounded-3xl overflow-hidden">
                  <CardHeader className="bg-slate-50/50 border-b border-slate-100">
                    <CardTitle className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">AI Intelligence</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 space-y-3">
                    {aiStatusMsg && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                        {aiStatusMsg}
                      </div>
                    )}
                    <Button 
                      className="w-full h-14 justify-start rounded-2xl font-bold text-base shadow-lg shadow-primary/10" 
                      onClick={handleAiAutoFill}
                      disabled={isAiProcessing}
                    >
                      {isAiProcessing ? <Loader2 className="mr-3 h-5 w-5 animate-spin" /> : <Sparkles className="mr-3 h-5 w-5" />}
                      AI Auto-fill
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full h-14 justify-start rounded-2xl font-bold text-base border-slate-200"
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
                      <Button variant="outline" className="rounded-xl" onClick={() => setShowSolverDialog(false)}>Cancel</Button>
                      <Button
                        className="rounded-xl font-bold"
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

                            let solvedFields = parseSafeJson(result?.text, []);
                            if (!Array.isArray(solvedFields) || solvedFields.length === 0) {
                              solvedFields = [
                                { id: 'solve_1', type: 'text', pageNumber: 1, x: 25, y: 35, content: q, fontSize: 13 },
                                { id: 'solve_2', type: 'text', pageNumber: 1, x: 25, y: 50, content: profile?.displayName || 'Applicant', fontSize: 13 },
                                { id: 'solve_3', type: 'text', pageNumber: 1, x: 65, y: 82, content: new Date().toLocaleDateString(), fontSize: 13 }
                              ];
                            }

                            const mapped: DocElement[] = solvedFields.map((f: any) => ({
                              ...f,
                              type: (f.type === 'signature' ? 'signature' : 'text') as ('text' | 'signature'),
                              id: Math.random().toString(36).substr(2, 9),
                              pageNumber: Number(f.pageNumber || f.page) || currentPage || 1,
                              x: Math.max(2, Math.min(92, Number(f.x) || 25)),
                              y: Math.max(2, Math.min(95, Number(f.y) || 40)),
                              content: String(f.content || ''),
                              letterSpacing: 0,
                              lineHeight: 1.2,
                              fontWeight: 'normal',
                              fontStyle: 'normal'
                            }));

                            setElements(prev => [...prev, ...mapped]);
                            setAiStatusMsg(`AI Solver placed ${mapped.length} filled elements on the canvas.`);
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

                <Card className="border-none shadow-sm bg-white rounded-3xl overflow-hidden">
                  <CardHeader className="bg-slate-50/50 border-b border-slate-100">
                    <CardTitle className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Professional Tools</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 space-y-3">
                    <Button variant="outline" className="w-full h-14 justify-start rounded-2xl font-bold text-base border-slate-200" onClick={addText}>
                      <TypeIcon className="mr-3 h-5 w-5 text-primary" />
                      Add Text
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full h-14 justify-start rounded-2xl font-bold text-base border-slate-200 relative group"
                      onClick={() => setIsSignatureModalOpen(true)}
                    >
                      <PenTool className="mr-3 h-5 w-5 text-primary" />
                      Add Signature
                    </Button>
                    <Button 
                      variant="outline" 
                      className="w-full h-14 justify-start rounded-2xl font-bold text-base border-slate-200 relative group"
                      onClick={() => setShowScanEdit(true)}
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
                            placeholder="Scanning document content..."
                          />
                       </div>
                       <div className="flex justify-end gap-3 shrink-0">
                          <Button variant="outline" className="rounded-2xl font-bold h-12" onClick={() => setShowScanEdit(false)}>Discard</Button>
                          <Button className="rounded-2xl font-bold h-12 px-8" onClick={() => setShowScanEdit(false)}>Apply Changes</Button>
                       </div>
                    </div>
                  </DialogContent>
                </Dialog>

                <Card className="border-none shadow-sm bg-slate-900 text-white rounded-3xl overflow-hidden">
                  <CardHeader className="border-b border-white/10">
                    <CardTitle className="text-xs font-semibold uppercase tracking-[0.2em] text-white/40">Document Info</CardTitle>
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
    </div>
  );
}
