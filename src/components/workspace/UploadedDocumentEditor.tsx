import React, { useState, useRef, useEffect } from 'react';
import { UserProfile, UploadedDocument } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from '@/components/ui/dialog';
import { 
  Download, 
  Save, 
  Loader2, 
  ChevronLeft, 
  ChevronRight, 
  ZoomIn, 
  ZoomOut, 
  X, 
  Type as TypeIcon, 
  Bold, 
  Italic, 
  Trash2, 
  PenTool, 
  Sparkles, 
  AlertCircle,
  Check, 
  User, 
  Mail, 
  Phone, 
  MapPin, 
  Briefcase, 
  Calendar, 
  FileCheck2, 
  RotateCcw,
  Maximize2,
  Copy,
  Building2,
  Share2,
  CheckCircle2,
  GripHorizontal,
  Minus,
  Plus,
  Move
} from 'lucide-react';
import { pdfjsLib } from '@/lib/pdfWorker';
import { safeHtml2Canvas as html2canvas } from '@/lib/html2canvasSafe';
import jsPDF from 'jspdf';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '@/lib/utils';
import { SignatureManager } from './SignatureManager';
import { ai, MODELS } from '@/lib/gemini';
import { updateUploadedDoc, shareUploadedDoc } from '@/lib/uploadedDocsStorage';
import { updateLocalProfileField } from '@/lib/profileStorage';
import { parseSafeJson } from '@/lib/aiUtils';

export interface DocOverlayElement {
  id: string;
  type: 'text' | 'signature' | 'checkbox';
  page: number;
  x: number; // percentage (0 - 100)
  y: number; // percentage (0 - 100)
  content: string; // text string, signature dataURL, or checkbox state ('tick' | 'cross')
  checkboxState?: 'tick' | 'cross';
  label?: string; 
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  color?: string;
  backgroundColor?: string;
  width?: number;
  height?: number;
}

interface DetectedFieldMatch {
  id: string;
  fieldName: string;
  mappedValue: string;
  type: 'text' | 'signature' | 'checkbox';
  page?: number;
  x: number;
  y: number;
  confidence?: string;
  selected: boolean;
}

interface UploadedDocumentEditorProps {
  isOpen: boolean;
  onClose: () => void;
  document: UploadedDocument | null;
  profile: UserProfile | null;
  onSaveSuccess?: (updatedDoc: UploadedDocument) => void;
}

// Sub-component to render individual PDF pages for multi-page document viewing & editing
function PdfPageViewer({
  pdfDoc,
  pageNum,
  elements,
  selectedElementId,
  onSelectElement,
  onUpdateElement,
  onRemoveElement,
  onStartDrag,
  onStartResize,
  draggingElementId,
  resizingElementId
}: {
  pdfDoc: any;
  pageNum: number;
  elements: DocOverlayElement[];
  selectedElementId: string | null;
  onSelectElement: (id: string) => void;
  onUpdateElement: (id: string, updates: Partial<DocOverlayElement>) => void;
  onRemoveElement: (id: string) => void;
  onStartDrag: (e: React.PointerEvent, el: DocOverlayElement) => void;
  onStartResize: (e: React.PointerEvent, el: DocOverlayElement) => void;
  draggingElementId: string | null;
  resizingElementId: string | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let renderTask: any = null;
    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      try {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.75 });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext('2d');
        if (!context) return;

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        renderTask = page.render({
          canvasContext: context,
          viewport: viewport,
        });
        await renderTask.promise;
      } catch (e: any) {
        if (e?.name !== 'RenderingCancelledException') {
          console.error(`PDF page ${pageNum} render error:`, e);
        }
      }
    }

    renderPage();
    return () => {
      if (renderTask && typeof renderTask.cancel === 'function') {
        try { renderTask.cancel(); } catch {}
      }
    };
  }, [pdfDoc, pageNum]);

  const pageElements = elements.filter(el => (el.page || 1) === pageNum);

  return (
    <div 
      className="pdf-page-container relative bg-white shadow-2xl rounded-lg overflow-hidden select-none my-4 mx-auto"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="absolute top-3 left-3 z-30 bg-slate-900/85 backdrop-blur-md text-white text-[11px] font-mono px-2.5 py-1 rounded-lg shadow-lg border border-white/10 pointer-events-none flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-primary" />
        Page {pageNum}
      </div>

      <canvas ref={canvasRef} className="block max-w-full h-auto bg-white" />

      {/* Overlays on this page */}
      {pageElements.map((el) => {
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
              isDragging && "opacity-90 cursor-grabbing shadow-2xl ring-primary",
              isResizing && "ring-primary shadow-2xl"
            )}
          >
            {el.type === 'text' ? (
              <div className={cn(
                "relative rounded border transition-all min-w-[48px] overflow-visible",
                isSelected
                  ? "bg-white/95 border-primary shadow-md"
                  : "bg-white/75 border-transparent hover:bg-white/95 hover:border-primary/40"
              )}>
                <div
                  onPointerDown={(e) => onStartDrag(e, el)}
                  className={cn(
                    "absolute -top-6 left-0 flex items-center gap-1 px-2 py-0.5 bg-slate-900 text-white rounded-md shadow-md cursor-grab active:cursor-grabbing select-none whitespace-nowrap z-50 transition-opacity",
                    isSelected || isDragging ? "opacity-100 pointer-events-auto" : "opacity-0 group-hover:opacity-100 pointer-events-auto"
                  )}
                  title="Drag to adjust position"
                >
                  <GripHorizontal className="h-3 w-3 text-primary" />
                  <span className="text-[10px] font-bold max-w-[110px] truncate">{el.label || 'Field'}</span>
                </div>

                <input
                  type="text"
                  value={el.content}
                  onChange={(e) => onUpdateElement(el.id, { content: e.target.value })}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectElement(el.id);
                  }}
                  style={{
                    fontSize: `${el.fontSize || 13}px`,
                    fontWeight: el.fontWeight || 'normal',
                    fontStyle: el.fontStyle || 'normal',
                    color: el.color || '#0f172a',
                    background: el.backgroundColor || 'transparent',
                    border: 'none',
                    outline: 'none',
                    width: `${Math.max(8, Math.min(44, (el.content?.length || 6) + 2))}ch`
                  }}
                  className="font-sans px-1.5 py-0.5 rounded cursor-text focus:bg-white block leading-tight"
                />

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
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveElement(el.id);
                    }}
                    className="h-5 w-5 rounded-full bg-red-600 hover:bg-red-700 active:scale-90 text-white flex items-center justify-center shadow-lg border border-white transition-transform hover:scale-110 cursor-pointer"
                    title="Delete text element"
                  >
                    <X className="h-3 w-3 stroke-[2.5]" />
                  </button>
                </div>
              </div>
            ) : el.type === 'checkbox' ? (
              <div 
                className="relative group/chk select-none flex items-center justify-center box-border"
                onPointerDown={(e) => onStartDrag(e, el)}
                style={{ 
                  cursor: isDragging ? 'grabbing' : 'grab', 
                  width: '26px', 
                  height: '26px',
                  minWidth: '26px',
                  minHeight: '26px'
                }}
                title="Click & drag to move checkbox. Click to toggle Tick/Cross."
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectElement(el.id);
                  const nextState = el.checkboxState === 'tick' ? 'cross' : 'tick';
                  onUpdateElement(el.id, { checkboxState: nextState, content: nextState });
                }}
              >
                <div className="w-full h-full bg-white/95 border-2 border-primary shadow-md rounded-md flex items-center justify-center font-black text-slate-900 select-none overflow-hidden box-border">
                  {el.checkboxState === 'cross' ? (
                    <span className="text-red-600 font-black text-base select-none leading-none flex items-center justify-center">✕</span>
                  ) : (
                    <span className="text-emerald-600 font-black text-base select-none leading-none flex items-center justify-center">✓</span>
                  )}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveElement(el.id);
                    }}
                    className="h-6 w-6 rounded-full bg-red-600 hover:bg-red-700 active:scale-90 text-white flex items-center justify-center shadow-lg border-2 border-white transition-transform hover:scale-110 cursor-pointer"
                    title="Delete checkbox"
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
                  style={{ width: el.width || 140, height: el.height || 55 }}
                  className="object-contain pointer-events-none select-none block"
                />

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
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveElement(el.id);
                    }}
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

export function UploadedDocumentEditor({
  isOpen,
  onClose,
  document: docItem,
  profile,
  onSaveSuccess
}: UploadedDocumentEditorProps) {
  // View & PDF States
  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [pdfDoc, setPdfDoc] = useState<any>(null);

  // Overlay Elements
  const [elements, setElements] = useState<DocOverlayElement[]>([]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  // Signature Modal
  const [isSigModalOpen, setIsSigModalOpen] = useState(false);

  // AI Matching States
  const [isAiMatching, setIsAiMatching] = useState(false);
  const [detectedFields, setDetectedFields] = useState<DetectedFieldMatch[]>([]);
  const [showAiMatchesModal, setShowAiMatchesModal] = useState(false);

  // Action Loading States
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // DOM Refs
  const editorPageRef = useRef<HTMLDivElement>(null);

  const isPdf = Boolean(
    docItem && (
      docItem.fileType?.includes('pdf') || 
      docItem.fileName?.toLowerCase().endsWith('.pdf') ||
      docItem.fileData?.startsWith('data:application/pdf') ||
      docItem.fileData?.startsWith('JVBERi0')
    )
  );
  const isImage = Boolean(docItem && docItem.fileType?.startsWith('image/'));

  // Initialize or restore saved elements
  useEffect(() => {
    if (docItem) {
      if (docItem.elements && Array.isArray(docItem.elements) && docItem.elements.length > 0) {
        setElements(docItem.elements);
      } else {
        setElements([]);
      }
      setCurrentPage(1);
      setZoom(1.1);
    }
  }, [docItem]);

  const [loadError, setLoadError] = useState<string | null>(null);

  // Load PDF or Image
  useEffect(() => {
    let isCancelled = false;
    async function loadDocument() {
      if (!docItem?.fileData) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError(null);
      try {
        if (isPdf) {
          let dataArray: Uint8Array;
          if (docItem.fileData.startsWith('data:')) {
            const base64Str = docItem.fileData.includes(',') ? docItem.fileData.split(',')[1] : docItem.fileData;
            const binary = atob(base64Str);
            const len = binary.length;
            dataArray = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
              dataArray[i] = binary.charCodeAt(i);
            }
          } else if (docItem.fileData.startsWith('http') || docItem.fileData.startsWith('blob:')) {
            const resp = await fetch(docItem.fileData);
            const buf = await resp.arrayBuffer();
            dataArray = new Uint8Array(buf);
          } else {
            try {
              const binary = atob(docItem.fileData);
              const len = binary.length;
              dataArray = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                dataArray[i] = binary.charCodeAt(i);
              }
            } catch {
              const resp = await fetch(docItem.fileData);
              const buf = await resp.arrayBuffer();
              dataArray = new Uint8Array(buf);
            }
          }

          const loadingTask = pdfjsLib.getDocument({
            data: dataArray,
            cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/cmaps/',
            cMapPacked: true,
          });

          const loadedPdf = await loadingTask.promise;
          if (!isCancelled) {
            setPdfDoc(loadedPdf);
            setNumPages(loadedPdf.numPages);
            setCurrentPage(1);
          }
        } else {
          setPdfDoc(null);
          setNumPages(1);
          setCurrentPage(1);
        }
      } catch (err: any) {
        console.error("Failed to load document for editing:", err);
        if (!isCancelled) {
          setLoadError(err?.message || "Failed to load document preview. Please check file format.");
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    loadDocument();
    return () => {
      isCancelled = true;
    };
  }, [docItem, isPdf]);

  // ---------------------------------------------------------------------------
  // ELEMENT MANAGEMENT
  // ---------------------------------------------------------------------------

  const addTextElement = (text: string = 'Click to edit text', label?: string) => {
    const newElement: DocOverlayElement = {
      id: `el_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      type: 'text',
      page: currentPage,
      x: 35 + (Math.random() * 10 - 5),
      y: 40 + (Math.random() * 10 - 5),
      content: text,
      label: label || 'Text',
      fontSize: 13,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#0f172a',
      backgroundColor: 'transparent'
    };
    setElements(prev => [...prev, newElement]);
    setSelectedElementId(newElement.id);
  };

  const addSignatureElement = (sigDataUrl: string) => {
    const newElement: DocOverlayElement = {
      id: `sig_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      type: 'signature',
      page: currentPage,
      x: 40,
      y: 70,
      content: sigDataUrl,
      label: 'Signature',
      width: 140,
      height: 55
    };
    setElements(prev => [...prev, newElement]);
    setSelectedElementId(newElement.id);
    setIsSigModalOpen(false);
  };

  const addCheckboxElement = (state: 'tick' | 'cross' = 'tick', label?: string) => {
    const newElement: DocOverlayElement = {
      id: `chk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      type: 'checkbox',
      page: currentPage,
      x: 35 + (Math.random() * 10 - 5),
      y: 40 + (Math.random() * 10 - 5),
      content: state,
      checkboxState: state,
      label: label || (state === 'tick' ? 'Checkbox (Tick)' : 'Checkbox (Cross)'),
      width: 26,
      height: 26
    };
    setElements(prev => [...prev, newElement]);
    setSelectedElementId(newElement.id);
  };

  const updateElement = (id: string, updates: Partial<DocOverlayElement>) => {
    setElements(prev => prev.map(el => (el.id === id ? { ...el, ...updates } : el)));
  };

  const removeElement = (id: string) => {
    setElements(prev => prev.filter(el => el.id !== id));
    if (selectedElementId === id) {
      setSelectedElementId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // INTERACTIVE DRAG & RESIZE ENGINE
  // ---------------------------------------------------------------------------
  const [draggingElementId, setDraggingElementId] = useState<string | null>(null);
  const [resizingElementId, setResizingElementId] = useState<string | null>(null);

  const handleStartDrag = (e: React.PointerEvent, element: DocOverlayElement) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedElementId(element.id);

    const container = (e.currentTarget as HTMLElement).closest('.pdf-page-container') as HTMLElement;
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

  const handleStartResize = (e: React.PointerEvent, element: DocOverlayElement) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedElementId(element.id);

    const startPointerX = e.clientX;
    const startWidth = element.width || 140;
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
    const curW = el.width || 140;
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
    const curW = el.width || 140;
    const curH = el.height || Math.round(curW * 0.4);
    const ratio = curH / (curW || 1);
    updateElement(elementId, {
      width: targetWidth,
      height: Math.round(targetWidth * ratio)
    });
  };

  // PROFILE DETAILS PALETTE
  const profileFieldPalette = [
    {
      label: 'Full Name',
      value: profile?.displayName || '',
      icon: User,
      color: 'bg-indigo-50 border-indigo-200 text-indigo-700'
    },
    {
      label: 'Date',
      value: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }),
      icon: Calendar,
      color: 'bg-emerald-50 border-emerald-200 text-emerald-700'
    },
    {
      label: 'Email',
      value: profile?.email || '',
      icon: Mail,
      color: 'bg-blue-50 border-blue-200 text-blue-700'
    },
    {
      label: 'Phone',
      value: profile?.phone || '',
      icon: Phone,
      color: 'bg-amber-50 border-amber-200 text-amber-700'
    },
    {
      label: 'Address',
      value: profile?.address || '',
      icon: MapPin,
      color: 'bg-purple-50 border-purple-200 text-purple-700'
    },
    {
      label: 'Job Title',
      value: profile?.experience?.[0]?.position || (profile?.experience?.[0] as any)?.title || 'Professional',
      icon: Briefcase,
      color: 'bg-rose-50 border-rose-200 text-rose-700'
    },
    {
      label: 'Company',
      value: docItem?.companyName || profile?.experience?.[0]?.company || '',
      icon: Building2,
      color: 'bg-teal-50 border-teal-200 text-teal-700'
    },
    {
      label: 'Nationality',
      value: profile?.nationality || '',
      icon: FileCheck2,
      color: 'bg-cyan-50 border-cyan-200 text-cyan-700'
    }
  ];

  const handlePushProfileField = (item: { label: string; value: string }) => {
    if (!item.value) {
      alert(`No ${item.label} found in your profile. You can add it in the Profile Settings.`);
      return;
    }
    addTextElement(item.value, item.label);
  };

  const handleApplyProfileSignature = () => {
    if (profile?.signatureURL) {
      addSignatureElement(profile.signatureURL);
    } else {
      setIsSigModalOpen(true);
    }
  };

  // ---------------------------------------------------------------------------
  // ADVANCED AI AUTO-MATCH ENGINE (Gemini Pro Vision across all pages)
  // ---------------------------------------------------------------------------

  const handleAiAutoMatchRequirements = async () => {
    setIsAiMatching(true);
    try {
      const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const userProfileContext = {
        fullName: profile?.displayName || '',
        email: profile?.email || '',
        phone: profile?.phone || '',
        address: profile?.address || '',
        nationality: profile?.nationality || '',
        visaStatus: profile?.visaStatus || '',
        dateOfBirth: profile?.dateOfBirth || '',
        gender: profile?.gender || '',
        currentJobTitle: profile?.experience?.[0]?.position || (profile?.experience?.[0] as any)?.title || '',
        company: docItem?.companyName || profile?.experience?.[0]?.company || '',
        skills: profile?.skills?.join(', ') || '',
        education: profile?.education?.[0]?.degree || profile?.education?.[0]?.school || '',
        languages: profile?.languages?.map(l => l.name).join(', ') || '',
        todayDate: todayStr,
        hasSignature: Boolean(profile?.signatureURL)
      };

      const pageImages: Array<{ page: number; data: string; mimeType: string }> = [];
      const extractedTextLines: string[] = [];
      const localLabelCandidates: Array<{ page: number; text: string; x: number; y: number; widthPct: number }> = [];

      if (isPdf && pdfDoc) {
        const renderedCanvases = document.querySelectorAll('.pdf-page-container canvas');
        const pagesToScan = Math.min(numPages || pdfDoc.numPages || 1, 5);

        for (let p = 1; p <= pagesToScan; p++) {
          let pageImgBase64 = '';
          const domCanvas = renderedCanvases[p - 1] as HTMLCanvasElement | undefined;
          if (domCanvas && domCanvas.width > 0 && domCanvas.height > 0) {
            pageImgBase64 = domCanvas.toDataURL('image/jpeg', 0.85).split(',')[1];
          }

          try {
            const page = await pdfDoc.getPage(p);
            const viewport = page.getViewport({ scale: 1.3 });

            if (!pageImgBase64) {
              const offCanvas = document.createElement('canvas');
              offCanvas.width = viewport.width;
              offCanvas.height = viewport.height;
              const ctx = offCanvas.getContext('2d');
              if (ctx) {
                await page.render({ canvasContext: ctx, viewport }).promise;
                pageImgBase64 = offCanvas.toDataURL('image/jpeg', 0.85).split(',')[1];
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
          } catch (pageErr) {
            console.warn(`Could not extract metadata for page ${p}:`, pageErr);
          }

          if (pageImgBase64) {
            pageImages.push({ page: p, data: pageImgBase64, mimeType: 'image/jpeg' });
          }
        }
      } else {
        if (docItem?.fileData?.startsWith('data:image/')) {
          const mimeMatch = docItem.fileData.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
          pageImages.push({
            page: 1,
            data: docItem.fileData.split(',')[1],
            mimeType: mimeMatch ? mimeMatch[1] : 'image/png'
          });
        } else if (editorPageRef.current) {
          const tempCanvas = await html2canvas(editorPageRef.current, { scale: 1.2, useCORS: true });
          pageImages.push({
            page: 1,
            data: tempCanvas.toDataURL('image/jpeg', 0.85).split(',')[1],
            mimeType: 'image/jpeg'
          });
        }
      }

      const prompt = `You are a precision document form-filling AI engine.
TASK: Inspect the document page image(s)${extractedTextLines.length > 0 ? ' and the exact PDF label coordinates below' : ''} to locate EVERY blank space, underline (_____), box, table cell, checkbox, and signature area that needs to be filled using the user's profile.

CRITICAL COORDINATE RULES:
- Return exact percentage coordinates (x: 0-100 from left, y: 0-100 from top) that place the filled value DIRECTLY INSIDE the blank space / on top of the blank line / inside the form box — NEVER on top of the printed label text!
- If a label is "Name: _________", place the value to the RIGHT of "Name:" (at the start of the blank line) at the same y%.
- If a label is above or below a box/line, place the value inside the empty box/above the line.
- Only fill fields that actually exist in the document. Include every relevant field across all pages.

USER PROFILE:
- Full Name: "${userProfileContext.fullName}"
- Email: "${userProfileContext.email}"
- Phone Number: "${userProfileContext.phone}"
- Address: "${userProfileContext.address}"
- Nationality: "${userProfileContext.nationality}"
- Visa Status: "${userProfileContext.visaStatus}"
- Date of Birth: "${userProfileContext.dateOfBirth}"
- Gender: "${userProfileContext.gender}"
- Current Job Title: "${userProfileContext.currentJobTitle}"
- Company: "${userProfileContext.company}"
- Skills: "${userProfileContext.skills}"
- Education: "${userProfileContext.education}"
- Languages: "${userProfileContext.languages}"
- Today's Date: "${userProfileContext.todayDate}"
- Saved Signature Available: ${userProfileContext.hasSignature ? 'YES' : 'NO'}

${extractedTextLines.length > 0 ? extractedTextLines.join('\n\n') : ''}

Return ONLY a valid JSON array of detected blank spaces to fill:
[
  {
    "id": "field_1",
    "fieldName": "Full Name",
    "mappedValue": "${userProfileContext.fullName || 'Candidate Name'}",
    "type": "text",
    "page": 1,
    "x": 28.0,
    "y": 34.5,
    "confidence": "high"
  }
]`;

      const parts: any[] = [{ text: prompt }];
      for (const img of pageImages) {
        parts.push({ text: `Document Page ${img.page}:` });
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }

      let parsed: any[] = [];
      try {
        const result = await ai.models.generateContent({
          model: MODELS.hydrogen,
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        });
        parsed = parseSafeJson(result?.text || '[]', []);
      } catch (aiErr) {
        console.warn("AI Auto-Match engine error, engaging coordinate matcher:", aiErr);
      }

      // Local coordinate-aware PDF label matcher fallback if AI returned nothing
      if ((!Array.isArray(parsed) || parsed.length === 0) && localLabelCandidates.length > 0) {
        const labelRules: Array<{ regex: RegExp; fieldName: string; value: string; type: 'text' | 'signature' }> = [
          { regex: /\b(full\s*name|employee\s*name|candidate\s*name|applicant\s*name|name)\b/i, fieldName: 'Full Name', value: userProfileContext.fullName, type: 'text' },
          { regex: /\b(e-?mail)\b/i, fieldName: 'Email', value: userProfileContext.email, type: 'text' },
          { regex: /\b(phone|mobile|tel|contact\s*no|contact\s*number)\b/i, fieldName: 'Phone', value: userProfileContext.phone, type: 'text' },
          { regex: /\b(address|residence)\b/i, fieldName: 'Address', value: userProfileContext.address, type: 'text' },
          { regex: /\b(nationality|citizenship)\b/i, fieldName: 'Nationality', value: userProfileContext.nationality, type: 'text' },
          { regex: /\b(date\s*of\s*birth|dob|birth\s*date)\b/i, fieldName: 'Date of Birth', value: userProfileContext.dateOfBirth, type: 'text' },
          { regex: /\b(gender|sex)\b/i, fieldName: 'Gender', value: userProfileContext.gender, type: 'text' },
          { regex: /\b(designation|job\s*title|position|role)\b/i, fieldName: 'Job Title', value: userProfileContext.currentJobTitle, type: 'text' },
          { regex: /\b(company|employer|organization)\b/i, fieldName: 'Company', value: userProfileContext.company, type: 'text' },
          { regex: /\b(signature|sign\s*here|signed\s*by)\b/i, fieldName: 'Signature', value: profile?.signatureURL ? '[Signature]' : userProfileContext.fullName, type: 'signature' },
          { regex: /\b(date)\b/i, fieldName: 'Date', value: userProfileContext.todayDate, type: 'text' }
        ];

        const matchedKeys = new Set<string>();
        const localMatches: any[] = [];
        for (const item of localLabelCandidates) {
          for (const rule of labelRules) {
            if (!rule.value) continue;
            const key = `${rule.fieldName}_${item.page}`;
            if (!matchedKeys.has(key) && rule.regex.test(item.text)) {
              matchedKeys.add(key);
              localMatches.push({
                id: `local_${localMatches.length + 1}`,
                fieldName: rule.fieldName,
                mappedValue: rule.value,
                type: rule.type,
                page: item.page,
                x: Math.min(82, item.x + item.widthPct + 2),
                y: Math.max(3, item.y - 1.5),
                confidence: 'medium'
              });
              break;
            }
          }
        }
        parsed = localMatches;
      }

      // Final clean fallback if neither vision nor PDF text layer yielded fields
      if (!Array.isArray(parsed) || parsed.length === 0) {
        parsed = [
          userProfileContext.fullName && { id: 'fb_name', fieldName: 'Full Name', mappedValue: userProfileContext.fullName, type: 'text', page: 1, x: 25, y: 30 },
          userProfileContext.email && { id: 'fb_email', fieldName: 'Email', mappedValue: userProfileContext.email, type: 'text', page: 1, x: 25, y: 40 },
          userProfileContext.phone && { id: 'fb_phone', fieldName: 'Phone', mappedValue: userProfileContext.phone, type: 'text', page: 1, x: 25, y: 50 },
          userProfileContext.address && { id: 'fb_addr', fieldName: 'Address', mappedValue: userProfileContext.address, type: 'text', page: 1, x: 25, y: 60 },
          { id: 'fb_date', fieldName: 'Date', mappedValue: userProfileContext.todayDate, type: 'text', page: 1, x: 65, y: 82 },
          { id: 'fb_sig', fieldName: 'Signature', mappedValue: '[Signature]', type: 'signature', page: 1, x: 25, y: 80 }
        ].filter(Boolean);
      }

      const matchesWithSelection: DetectedFieldMatch[] = parsed.map((m: any, idx: number) => ({
        id: m.id || `m_${idx}`,
        fieldName: m.fieldName || 'Form Field',
        mappedValue: m.mappedValue || '',
        type: m.type === 'signature' ? 'signature' : m.type === 'checkbox' ? 'checkbox' : 'text',
        page: Math.max(1, Math.min(numPages, Number(m.page) || 1)),
        x: Math.max(2, Math.min(92, Number(m.x) || 25)),
        y: Math.max(2, Math.min(95, Number(m.y) || 50)),
        confidence: m.confidence || 'high',
        selected: true
      }));

      const newElementsToAdd: DocOverlayElement[] = [];
      for (const match of matchesWithSelection) {
        if (!match.mappedValue && match.type === 'text') continue;
        const targetPage = match.page || 1;
        if (match.type === 'signature') {
          const sigUrl = profile?.signatureURL || '';
          if (sigUrl) {
            newElementsToAdd.push({
              id: `ai_sig_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              type: 'signature',
              page: targetPage,
              x: match.x,
              y: match.y,
              content: sigUrl,
              label: match.fieldName,
              width: 140,
              height: 55
            });
          } else {
            newElementsToAdd.push({
              id: `ai_txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              type: 'text',
              page: targetPage,
              x: match.x,
              y: match.y,
              content: profile?.displayName || 'Applicant',
              label: match.fieldName,
              fontSize: 13,
              fontWeight: 'bold',
              fontStyle: 'italic',
              color: '#1e3a8a'
            });
          }
        } else if (match.type === 'checkbox') {
          const chkState = (match.mappedValue === 'cross') ? 'cross' : 'tick';
          newElementsToAdd.push({
            id: `ai_chk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            type: 'checkbox',
            page: targetPage,
            x: match.x,
            y: match.y,
            content: chkState,
            checkboxState: chkState,
            label: match.fieldName,
            width: 24,
            height: 24
          });
        } else {
          newElementsToAdd.push({
            id: `ai_txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            type: 'text',
            page: targetPage,
            x: match.x,
            y: match.y,
            content: match.mappedValue || '',
            label: match.fieldName,
            fontSize: 13,
            fontWeight: 'normal',
            color: '#0f172a'
          });
        }
      }

      setElements(prev => [...prev, ...newElementsToAdd]);
      setSaveSuccessMsg(`Filled ${newElementsToAdd.length} form spaces from your profile!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.warn("AI Auto-Match notice:", err);
      setSaveSuccessMsg("Could not auto-scan document. Try adding profile fields from the palette.");
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } finally {
      setIsAiMatching(false);
    }
  };

  const handleApplyAiMatches = () => {
    const selectedMatches = detectedFields.filter(f => f.selected);
    const newElementsToAdd: DocOverlayElement[] = [];

    for (const match of selectedMatches) {
      const targetPage = match.page || 1;
      if (match.type === 'signature') {
        const sigUrl = profile?.signatureURL || '';
        if (sigUrl) {
          newElementsToAdd.push({
            id: `ai_sig_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            type: 'signature',
            page: targetPage,
            x: match.x,
            y: match.y,
            content: sigUrl,
            label: match.fieldName,
            width: 140,
            height: 55
          });
        } else {
          newElementsToAdd.push({
            id: `ai_txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            type: 'text',
            page: targetPage,
            x: match.x,
            y: match.y,
            content: `[Signed: ${profile?.displayName || 'Applicant'}]`,
            label: match.fieldName,
            fontSize: 13,
            fontWeight: 'bold',
            fontStyle: 'italic',
            color: '#1e3a8a'
          });
        }
      } else if (match.type === 'checkbox') {
        const chkState = (match.mappedValue === 'cross') ? 'cross' : 'tick';
        newElementsToAdd.push({
          id: `ai_chk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          type: 'checkbox',
          page: targetPage,
          x: match.x,
          y: match.y,
          content: chkState,
          checkboxState: chkState,
          label: match.fieldName,
          width: 26,
          height: 26
        });
      } else {
        newElementsToAdd.push({
          id: `ai_txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          type: 'text',
          page: targetPage,
          x: match.x,
          y: match.y,
          content: match.mappedValue || '',
          label: match.fieldName,
          fontSize: 13,
          fontWeight: 'normal',
          color: '#0f172a'
        });
      }
    }

    setElements(prev => [...prev, ...newElementsToAdd]);
    setShowAiMatchesModal(false);
    setSaveSuccessMsg(`Pushed ${newElementsToAdd.length} profile fields to document requirements!`);
    setTimeout(() => setSaveSuccessMsg(null), 4000);
  };

  // ---------------------------------------------------------------------------
  // SAVE & MULTI-PAGE EXPORT
  // ---------------------------------------------------------------------------

  const generateMergedDataUrl = async (): Promise<string> => {
    if (!docItem) return docItem?.fileData || '';
    if (!isPdf || numPages <= 1) {
      if (!editorPageRef.current) return docItem.fileData;
      const canvas = await html2canvas(editorPageRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff'
      });
      return canvas.toDataURL('image/png', 0.95);
    }

    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageContainers = document.querySelectorAll('.pdf-page-container');
    if (pageContainers.length === 0 && editorPageRef.current) {
      const canvas = await html2canvas(editorPageRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png', 0.95);
      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      return pdf.output('datauristring');
    }

    for (let i = 0; i < pageContainers.length; i++) {
      if (i > 0) pdf.addPage();
      const el = pageContainers[i] as HTMLElement;
      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff'
      });
      const imgData = canvas.toDataURL('image/png', 0.95);
      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    }
    return pdf.output('datauristring');
  };

  const handleSaveToVault = async () => {
    if (!profile?.uid || !docItem) return;
    setIsSaving(true);
    setSaveSuccessMsg(null);

    try {
      const updatedFileData = await generateMergedDataUrl();
      const updatedDoc = await updateUploadedDoc(profile.uid, docItem.id, {
        fileData: updatedFileData,
        elements: elements,
        notes: docItem.notes || `Signed and edited with ${elements.length} details applied.`,
        updatedAt: new Date().toISOString()
      });

      setSaveSuccessMsg("Successfully saved signed document to Cloud Vault!");
      if (onSaveSuccess) {
        onSaveSuccess(updatedDoc);
      }
      setTimeout(() => setSaveSuccessMsg(null), 3500);
    } catch (err: any) {
      console.error("Save to vault failed:", err);
      alert(`Could not save document: ${err.message || 'Please check your connection and try again.'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!docItem) return;
    setIsExporting(true);

    try {
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageContainers = document.querySelectorAll('.pdf-page-container');
      if (pageContainers.length === 0 && editorPageRef.current) {
        const canvas = await html2canvas(editorPageRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
        const imgData = canvas.toDataURL('image/png', 1.0);
        const imgProps = pdf.getImageProperties(imgData);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`Signed_${docItem.fileName ? docItem.fileName.replace(/\.[^/.]+$/, "") : "document"}.pdf`);
        return;
      }

      for (let i = 0; i < pageContainers.length; i++) {
        if (i > 0) pdf.addPage();
        const el = pageContainers[i] as HTMLElement;
        const canvas = await html2canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff'
        });
        const imgData = canvas.toDataURL('image/png', 1.0);
        const imgProps = pdf.getImageProperties(imgData);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      }
      pdf.save(`Signed_${docItem.fileName ? docItem.fileName.replace(/\.[^/.]+$/, "") : "document"}.pdf`);
    } catch (err) {
      console.error("Download failed:", err);
      alert("Failed to export PDF. Please ensure all images have finished loading.");
    } finally {
      setIsExporting(false);
    }
  };

  const selectedElement = elements.find(el => el.id === selectedElementId);

  if (!isOpen || !docItem) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent 
        className="max-w-[96vw] w-[1380px] h-[95vh] p-0 flex flex-col rounded-[2.5rem] overflow-hidden bg-slate-950 border-slate-800 text-white shadow-2xl"
      >
        {/* TOP HEADER BAR */}
        <DialogHeader className="p-4 sm:p-5 bg-slate-900/90 border-b border-white/10 shrink-0 flex flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-primary/20 text-primary rounded-2xl shrink-0">
              <PenTool className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-black tracking-tight truncate text-white">
                {docItem.title}
              </DialogTitle>
              <div className="flex items-center gap-2 text-xs text-white/50 font-medium">
                <span className="uppercase font-mono text-[10px] bg-white/10 px-2 py-0.5 rounded text-white/80">
                  {isPdf ? `PDF (${numPages} Pages)` : 'IMAGE'}
                </span>
                {docItem.companyName && (
                  <span className="truncate hidden sm:inline">• {docItem.companyName}</span>
                )}
                <span>• {elements.length} elements added</span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            {saveSuccessMsg && (
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-950/80 border border-emerald-800/50 px-3 py-1.5 rounded-full animate-fade-in">
                <Check className="h-3.5 w-3.5" /> {saveSuccessMsg}
              </span>
            )}

            <Button
              size="sm"
              variant="outline"
              className="rounded-xl border-white/10 text-white bg-white/5 hover:bg-white/10 font-bold text-xs h-9 px-3 gap-1.5"
              onClick={handleDownloadPdf}
              disabled={isExporting}
            >
              {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 text-primary" />}
              <span className="hidden sm:inline">Download PDF</span>
            </Button>

            <Button
              size="sm"
              className="rounded-xl bg-primary hover:bg-primary/90 text-white font-bold text-xs h-9 px-4 shadow-lg shadow-primary/20 gap-1.5"
              onClick={handleSaveToVault}
              disabled={isSaving}
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Save to Vault</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="rounded-xl text-white/50 hover:text-white hover:bg-white/10 h-9 w-9 ml-1"
              onClick={onClose}
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </DialogHeader>

        {/* MAIN STUDIO WORKSPACE */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* DOCUMENT CANVAS STAGE */}
          <div className="flex-1 flex flex-col bg-slate-900/60 overflow-hidden relative">
            {/* Viewport Control Bar */}
            <div className="p-3 bg-slate-900 border-b border-white/10 flex items-center justify-between text-xs text-white/70">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-white/80 font-mono font-bold px-2 py-1 bg-white/5 rounded-lg border border-white/10">
                  {isPdf ? `${numPages} Pages Loaded (Scroll to view all)` : 'Image Document'}
                </span>
              </div>

              <div className="hidden md:flex items-center gap-2">
                <span className="text-[11px] text-white/50">
                  Click and drag elements to position on lines or boxes.
                </span>
              </div>

              {/* Zoom Controls */}
              <div className="flex items-center gap-1.5 bg-white/5 px-2 py-1 rounded-xl border border-white/10">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-white hover:bg-white/10"
                  onClick={() => setZoom(z => Math.max(0.6, z - 0.15))}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="w-10 text-center font-mono font-bold text-[11px]">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-white hover:bg-white/10"
                  onClick={() => setZoom(z => Math.min(2.5, z + 0.15))}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Document Pages Scrollable Container */}
            <div 
              className="flex-1 overflow-auto p-4 md:p-8 flex flex-col items-center bg-slate-950/70 min-h-[600px]"
              onClick={() => setSelectedElementId(null)}
            >
              {loading ? (
                <div className="flex flex-col items-center justify-center gap-3 text-white/60 p-12 my-auto">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <p className="text-sm font-semibold">Rendering all pages of document...</p>
                </div>
              ) : loadError ? (
                <div className="flex flex-col items-center justify-center gap-3 text-white/60 p-12 bg-white/5 rounded-2xl border border-white/10 max-w-md text-center my-auto">
                  <AlertCircle className="h-10 w-10 text-amber-400" />
                  <p className="text-sm font-bold text-white">Could not render document preview</p>
                  <p className="text-xs text-white/50">{loadError}</p>
                </div>
              ) : (
                <div 
                  className="transition-transform duration-100 ease-out origin-top flex flex-col items-center w-full"
                  style={{ transform: `scale(${zoom})` }}
                >
                  {isPdf && pdfDoc ? (
                    Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                      <PdfPageViewer
                        key={pageNum}
                        pdfDoc={pdfDoc}
                        pageNum={pageNum}
                        elements={elements}
                        selectedElementId={selectedElementId}
                        onSelectElement={setSelectedElementId}
                        onUpdateElement={updateElement}
                        onRemoveElement={removeElement}
                        onStartDrag={handleStartDrag}
                        onStartResize={handleStartResize}
                        draggingElementId={draggingElementId}
                        resizingElementId={resizingElementId}
                      />
                    ))
                  ) : (
                    <div 
                      ref={editorPageRef}
                      className="pdf-page-container relative bg-white shadow-2xl rounded-lg overflow-hidden select-none my-4 mx-auto"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <img 
                        src={docItem.fileData} 
                        alt={docItem.title} 
                        className="block max-w-full h-auto object-contain bg-white" 
                        style={{ maxHeight: '85vh' }}
                      />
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
                              isDragging && "opacity-90 cursor-grabbing shadow-2xl ring-primary",
                              isResizing && "ring-primary shadow-2xl"
                            )}
                          >
                            {el.type === 'text' ? (
                              <div className="relative bg-white/95 backdrop-blur-xs rounded-lg border border-primary/20 shadow-sm min-w-[60px] overflow-visible">
                                <div
                                  onPointerDown={(e) => handleStartDrag(e, el)}
                                  className="flex items-center justify-between px-2 py-0.5 bg-primary/10 hover:bg-primary/20 text-primary border-b border-primary/15 rounded-t-lg cursor-grab active:cursor-grabbing select-none"
                                >
                                  <span className="flex items-center gap-1 text-[10px] font-bold">
                                    <GripHorizontal className="h-3 w-3" />
                                    <span className="truncate max-w-[80px]">{el.label || 'Text'}</span>
                                  </span>
                                  <span className="text-[9px] opacity-60 font-mono">Move</span>
                                </div>
                                <div className="p-1">
                                  <input
                                    type="text"
                                    value={el.content}
                                    onChange={(e) => updateElement(el.id, { content: e.target.value })}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedElementId(el.id);
                                    }}
                                    style={{
                                      fontSize: `${el.fontSize || 13}px`,
                                      fontWeight: el.fontWeight || 'normal',
                                      fontStyle: el.fontStyle || 'normal',
                                      color: el.color || '#0f172a',
                                      background: el.backgroundColor || 'transparent',
                                      border: 'none',
                                      outline: 'none',
                                      width: 'auto',
                                      minWidth: '50px'
                                    }}
                                    className="font-sans px-1 py-0.5 rounded cursor-text focus:bg-white focus:ring-1 focus:ring-primary/40 block"
                                  />
                                </div>
                              </div>
                            ) : el.type === 'checkbox' ? (
                              <div 
                                className="relative group/chk select-none flex items-center justify-center box-border"
                                onPointerDown={(e) => handleStartDrag(e, el)}
                                style={{ cursor: isDragging ? 'grabbing' : 'grab', width: '26px', height: '26px' }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedElementId(el.id);
                                  const nextState = el.checkboxState === 'tick' ? 'cross' : 'tick';
                                  updateElement(el.id, { checkboxState: nextState, content: nextState });
                                }}
                              >
                                <div className="w-full h-full bg-white/95 border-2 border-primary shadow-md rounded-md flex items-center justify-center font-black text-slate-900 select-none overflow-hidden box-border">
                                  {el.checkboxState === 'cross' ? (
                                    <span className="text-red-600 font-black text-base select-none leading-none flex items-center justify-center">✕</span>
                                  ) : (
                                    <span className="text-emerald-600 font-black text-base select-none leading-none flex items-center justify-center">✓</span>
                                  )}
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
                                  style={{ width: el.width || 140, height: el.height || 55 }}
                                  className="object-contain pointer-events-none select-none block"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT SIDEBAR: TOOLS & AI INSPECTOR */}
          <div className="w-full lg:w-[380px] bg-slate-900 border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col h-auto lg:h-full overflow-y-auto">
            <div className="p-5 space-y-6">
              
              {/* SMART AI INSPECTOR */}
              <div className="p-4 rounded-3xl bg-gradient-to-br from-indigo-950/80 via-slate-900 to-indigo-900/40 border border-indigo-500/30 shadow-xl space-y-3">
                <div className="flex items-center gap-2 text-indigo-400">
                  <Sparkles className="h-4 w-4" />
                  <span className="text-xs font-black uppercase tracking-wider">Advanced AI Scanner & Matcher</span>
                </div>
                <p className="text-xs text-white/70 leading-relaxed">
                  Automatically capture text, signature lines, and checkboxes across all pages and fill details from your profile without spilling.
                </p>
                <Button
                  className="w-full rounded-2xl font-bold bg-indigo-600 hover:bg-indigo-500 text-white text-xs h-10 shadow-lg shadow-indigo-600/30 gap-2"
                  onClick={handleAiAutoMatchRequirements}
                  disabled={isAiMatching || loading}
                >
                  {isAiMatching ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Scanning All Pages with AI...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 text-indigo-200" />
                      Auto-Scan & Fill All Details
                    </>
                  )}
                </Button>
              </div>

              {/* QUICK INSERT PROFILE DETAILS PALETTE */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-wider text-white/50">
                    Push Details from Profile
                  </h4>
                  <span className="text-[10px] text-white/40 font-mono">1-Click Drop</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {profileFieldPalette.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={idx}
                        onClick={() => handlePushProfileField(item)}
                        className={cn(
                          "p-2.5 rounded-2xl text-left border text-xs font-semibold flex items-center gap-2 transition-all hover:scale-[1.02] active:scale-95 group",
                          item.color
                        )}
                        title={`Drop ${item.label} onto document`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold text-[11px] truncate leading-tight">
                            {item.label}
                          </span>
                          <span className="block text-[9px] opacity-75 truncate leading-tight">
                            {item.value || 'Empty in profile'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Profile Signature One-Click */}
                <div className="pt-1">
                  {profile?.signatureURL ? (
                    <div className="space-y-1.5">
                      <Button
                        variant="outline"
                        className="w-full rounded-2xl border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold text-xs h-11 justify-between px-3 group"
                        onClick={handleApplyProfileSignature}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          <span className="truncate">Insert Saved Signature</span>
                        </span>
                        <div className="h-7 w-12 bg-white/10 rounded-lg p-0.5 flex items-center justify-center shrink-0">
                          <img src={profile.signatureURL} alt="Saved" className="max-h-full max-w-full object-contain" />
                        </div>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full text-[11px] font-bold text-white/50 hover:text-white h-7 justify-center gap-1.5"
                        onClick={() => setIsSigModalOpen(true)}
                      >
                        <PenTool className="h-3 w-3" /> Draw or Upload New Signature
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      className="w-full rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold text-xs h-11 justify-between px-3.5 group"
                      onClick={() => setIsSigModalOpen(true)}
                    >
                      <span className="flex items-center gap-2">
                        <PenTool className="h-4 w-4 text-emerald-400" />
                        + Add Signature
                      </span>
                      <span className="text-[10px] text-white/40 group-hover:text-white/70 font-mono">
                        Draw / Scan
                      </span>
                    </Button>
                  )}
                </div>
              </div>

              {/* MANUAL TOOLS: TEXT & CHECKBOXES */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <h4 className="text-xs font-black uppercase tracking-wider text-white/50">
                  Standard Editing Tools
                </h4>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    className="rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold text-xs h-11 gap-2"
                    onClick={() => addTextElement('Custom Text', 'Custom Text')}
                  >
                    <TypeIcon className="h-4 w-4 text-primary" />
                    Add Text Box
                  </Button>

                  <Button
                    variant="outline"
                    className="rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold text-xs h-11 gap-2"
                    onClick={() => setIsSigModalOpen(true)}
                  >
                    <PenTool className="h-4 w-4 text-emerald-400" />
                    New Signature
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-2 mt-2">
                  <Button
                    variant="outline"
                    className="rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold text-xs h-10 gap-2"
                    onClick={() => addCheckboxElement('tick', 'Checkbox (Tick)')}
                  >
                    <span className="text-emerald-400 font-black text-base">✓</span>
                    Add Tick Box
                  </Button>
                  <Button
                    variant="outline"
                    className="rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-bold text-xs h-10 gap-2"
                    onClick={() => addCheckboxElement('cross', 'Checkbox (Cross)')}
                  >
                    <span className="text-red-400 font-black text-base">✕</span>
                    Add Cross Box
                  </Button>
                </div>
              </div>

              {/* SELECTED ELEMENT CONTROLLER */}
              {selectedElement && (
                <div className="p-4 rounded-3xl bg-white/5 border border-white/10 space-y-4 animate-fade-in">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-xs font-black uppercase tracking-wider text-primary flex items-center gap-1.5">
                      {selectedElement.type === 'text' ? <TypeIcon className="h-3.5 w-3.5" /> : selectedElement.type === 'checkbox' ? <Check className="h-3.5 w-3.5" /> : <PenTool className="h-3.5 w-3.5" />}
                      Editing {selectedElement.label || selectedElement.type} (Page {selectedElement.page || 1})
                    </span>
                    <button
                      onClick={() => removeElement(selectedElement.id)}
                      className="text-red-400 hover:text-red-300 text-xs font-bold flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </div>

                  {selectedElement.type === 'text' && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant={selectedElement.fontWeight === 'bold' ? 'secondary' : 'outline'}
                          className="rounded-xl h-8 px-2.5 text-xs font-bold border-white/10 text-white"
                          onClick={() => updateElement(selectedElement.id, {
                            fontWeight: selectedElement.fontWeight === 'bold' ? 'normal' : 'bold'
                          })}
                        >
                          <Bold className="h-3.5 w-3.5" />
                        </Button>

                        <Button
                          size="sm"
                          variant={selectedElement.fontStyle === 'italic' ? 'secondary' : 'outline'}
                          className="rounded-xl h-8 px-2.5 text-xs font-bold border-white/10 text-white"
                          onClick={() => updateElement(selectedElement.id, {
                            fontStyle: selectedElement.fontStyle === 'italic' ? 'normal' : 'italic'
                          })}
                        >
                          <Italic className="h-3.5 w-3.5" />
                        </Button>

                        {/* Quick Color Presets */}
                        <div className="flex items-center gap-1.5 ml-auto">
                          {['#0f172a', '#1e3a8a', '#b91c1c', '#047857'].map((c) => (
                            <button
                              key={c}
                              onClick={() => updateElement(selectedElement.id, { color: c })}
                              style={{ backgroundColor: c }}
                              className={cn(
                                "h-5 w-5 rounded-full border border-white/30 transition-transform",
                                selectedElement.color === c && "scale-125 ring-2 ring-white"
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedElement.type === 'checkbox' && (
                    <div className="space-y-3">
                      <label className="text-[11px] font-bold text-white/60">Checkbox Mark Type</label>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant={selectedElement.checkboxState === 'tick' ? 'default' : 'outline'}
                          className="flex-1 rounded-xl h-9 text-xs font-bold gap-1.5"
                          onClick={() => updateElement(selectedElement.id, { checkboxState: 'tick', content: 'tick' })}
                        >
                          <span className="text-emerald-400 font-black">✓</span> Tick (✓)
                        </Button>
                        <Button
                          size="sm"
                          variant={selectedElement.checkboxState === 'cross' ? 'default' : 'outline'}
                          className="flex-1 rounded-xl h-9 text-xs font-bold gap-1.5"
                          onClick={() => updateElement(selectedElement.id, { checkboxState: 'cross', content: 'cross' })}
                        >
                          <span className="text-red-400 font-black">✕</span> Cross (✕)
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        </div>
      </DialogContent>

      {/* SIGNATURE MANAGER MODAL */}
      {isSigModalOpen && (
        <SignatureManager
          isOpen={isSigModalOpen}
          onClose={() => setIsSigModalOpen(false)}
          savedSignature={profile?.signatureURL}
          onConfirm={(sigUrl) => {
            addSignatureElement(sigUrl);
          }}
        />
      )}

      {/* AI MATCHES REVIEW DIALOG */}
      <Dialog open={showAiMatchesModal} onOpenChange={setShowAiMatchesModal}>
        <DialogContent className="max-w-2xl bg-slate-950 border-slate-800 text-white rounded-[2rem] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-indigo-400" />
              Advanced AI Document Scanner Results
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 my-2">
            <p className="text-xs text-white/70">
              The AI scanner successfully detected the following requirements across all pages of your document and mapped them from your profile:
            </p>

            <div className="max-h-[360px] overflow-y-auto space-y-2 pr-1">
              {detectedFields.map((field, idx) => (
                <div 
                  key={field.id}
                  className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={field.selected}
                      onChange={(e) => {
                        const updated = [...detectedFields];
                        updated[idx].selected = e.target.checked;
                        setDetectedFields(updated);
                      }}
                      className="rounded border-white/20 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                    />
                    <div>
                      <span className="font-bold text-white block">{field.fieldName}</span>
                      <span className="text-white/50 text-[10px]">
                        Page {field.page || 1} • Type: {field.type} • Conf: {field.confidence}
                      </span>
                    </div>
                  </div>
                  <div className="font-mono bg-white/10 px-2.5 py-1 rounded-lg text-indigo-300 max-w-[200px] truncate">
                    {field.mappedValue}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              className="rounded-xl border-white/10 text-white bg-white/5 hover:bg-white/10 text-xs font-bold"
              onClick={() => setShowAiMatchesModal(false)}
            >
              Cancel
            </Button>
            <Button
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30"
              onClick={handleApplyAiMatches}
            >
              Fill & Place All Mapped Details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
