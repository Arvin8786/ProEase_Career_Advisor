import React, { useRef, useState, useEffect, useCallback } from 'react';
import SignaturePad from 'signature_pad';
import { Button } from '@/components/ui/button';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription
} from '@/components/ui/dialog';
import { 
  PenTool, 
  Camera, 
  Upload, 
  Trash2, 
  Check, 
  Sparkles, 
  Loader2,
  RefreshCw,
  Eye,
  Sliders,
  CheckCircle2,
  BookmarkCheck,
  FileCheck
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from '@/lib/utils';

interface SignatureManagerProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (signatureDataUrl: string, saveToProfile?: boolean) => void;
  savedSignature?: string | null;
  onSaveToProfile?: (signatureDataUrl: string) => Promise<void> | void;
}

// Background removal and enhancement processor
function processSignatureImage(
  dataUrl: string,
  threshold: number,
  inkMode: 'black' | 'blue' | 'original'
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(dataUrl);

        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;

        let minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0;
        let inkPixels = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];

          if (a === 0) continue;

          // Luminance
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;

          if (lum >= threshold) {
            // Paper / bright background -> transparent
            data[i + 3] = 0;
          } else {
            // Ink pixel
            // Anti-aliasing gradient for soft edges
            const diff = threshold - lum;
            const alpha = Math.min(255, Math.max(0, Math.round((diff / 35) * 255)));
            data[i + 3] = alpha;

            if (inkMode === 'black') {
              // Deep executive black/charcoal
              data[i] = 15;
              data[i + 1] = 23;
              data[i + 2] = 42;
            } else if (inkMode === 'blue') {
              // Executive navy blue
              data[i] = 30;
              data[i + 1] = 58;
              data[i + 2] = 138;
            } else {
              // Natural ink with enhanced clarity
              data[i] = Math.max(0, r - 25);
              data[i + 1] = Math.max(0, g - 25);
              data[i + 2] = Math.max(0, b - 25);
            }

            const px = (i / 4) % canvas.width;
            const py = Math.floor((i / 4) / canvas.width);
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
            inkPixels++;
          }
        }

        ctx.putImageData(imgData, 0, 0);

        // Auto-trim empty margins around the signature
        if (inkPixels > 15 && maxX > minX && maxY > minY) {
          const padding = 16;
          const cropX = Math.max(0, minX - padding);
          const cropY = Math.max(0, minY - padding);
          const cropW = Math.min(canvas.width - cropX, (maxX - minX) + padding * 2);
          const cropH = Math.min(canvas.height - cropY, (maxY - minY) + padding * 2);

          const trimmed = document.createElement('canvas');
          trimmed.width = cropW;
          trimmed.height = cropH;
          const trimmedCtx = trimmed.getContext('2d');
          if (trimmedCtx) {
            trimmedCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
            return resolve(trimmed.toDataURL('image/png'));
          }
        }

        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        console.error("Signature processing error:", err);
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// Trim canvas drawing
function trimCanvas(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  let minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0;
  let hasPixels = false;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 10) {
      const px = (i / 4) % canvas.width;
      const py = Math.floor((i / 4) / canvas.width);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      hasPixels = true;
    }
  }

  if (!hasPixels || maxX <= minX || maxY <= minY) {
    return canvas.toDataURL('image/png');
  }

  const padding = 12;
  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(canvas.width - cropX, (maxX - minX) + padding * 2);
  const cropH = Math.min(canvas.height - cropY, (maxY - minY) + padding * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cropW;
  trimmed.height = cropH;
  const trimmedCtx = trimmed.getContext('2d');
  if (trimmedCtx) {
    trimmedCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    return trimmed.toDataURL('image/png');
  }
  return canvas.toDataURL('image/png');
}

export function SignatureManager({ 
  isOpen, 
  onClose, 
  onConfirm, 
  savedSignature,
  onSaveToProfile 
}: SignatureManagerProps) {
  const [activeTab, setActiveTab] = useState<'draw' | 'upload' | 'camera' | 'saved'>(
    savedSignature ? 'saved' : 'draw'
  );
  
  // Draw State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // The dialog mounts its content after `isOpen` flips, so re-run the pad setup when the canvas appears.
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const setCanvasNode = useCallback((node: HTMLCanvasElement | null) => {
    canvasRef.current = node;
    setCanvasEl(node);
  }, []);
  const sigPadRef = useRef<SignaturePad | null>(null);
  const [drawColor, setDrawColor] = useState<string>('#0f172a'); // default black
  const [penWidth, setPenWidth] = useState<number>(2.5);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [drawPreview, setDrawPreview] = useState<string | null>(null);

  // Upload & Camera State
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [rawImage, setRawImage] = useState<string | null>(null);
  const [processedSignature, setProcessedSignature] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [threshold, setThreshold] = useState<number>(205);
  const [inkMode, setInkMode] = useState<'black' | 'blue' | 'original'>('black');
  const [previewBackground, setPreviewBackground] = useState<'checkered' | 'white'>('checkered');
  const [showOriginal, setShowOriginal] = useState(false);

  // Persistence checkbox
  const [saveToVault, setSaveToVault] = useState(true);
  const [saveError, setSaveError] = useState('');

  // Reset or setup whenever opened
  useEffect(() => {
    if (isOpen) {
      setSaveError('');
      if (savedSignature) {
        setActiveTab('saved');
      } else {
        setActiveTab('draw');
      }
      setHasDrawn(false);
      setDrawPreview(null);
      setRawImage(null);
      setProcessedSignature(null);
    } else {
      stopCamera();
    }
  }, [isOpen, savedSignature]);

  // Canvas setup for Draw Tab
  const resizeCanvas = useCallback(() => {
    if (canvasRef.current) {
      const canvas = canvasRef.current;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const width = canvas.offsetWidth;
      const height = canvas.offsetHeight;
      if (width > 0 && height > 0) {
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.scale(ratio, ratio);
        }
        sigPadRef.current?.clear();
        setHasDrawn(false);
        setDrawPreview(null);
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'draw' && canvasEl && isOpen) {
      sigPadRef.current?.off();
      sigPadRef.current = new SignaturePad(canvasEl, {
        backgroundColor: 'rgba(255, 255, 255, 0)',
        penColor: drawColor,
        minWidth: Math.max(0.5, penWidth - 1),
        maxWidth: penWidth + 1
      });

      sigPadRef.current.addEventListener("endStroke", () => {
        setHasDrawn(true);
      });

      const timeout = setTimeout(resizeCanvas, 80);
      window.addEventListener("resize", resizeCanvas);
      return () => {
        window.removeEventListener("resize", resizeCanvas);
        clearTimeout(timeout);
      };
    }
  }, [activeTab, isOpen, canvasEl, drawColor, penWidth, resizeCanvas]);

  // Handle ink color change
  const handleColorChange = (color: string) => {
    setDrawColor(color);
    if (sigPadRef.current) {
      sigPadRef.current.penColor = color;
    }
  };

  const handleClearDraw = () => {
    sigPadRef.current?.clear();
    setHasDrawn(false);
    setDrawPreview(null);
  };

  const handleGenerateDrawPreview = () => {
    if (!sigPadRef.current || sigPadRef.current.isEmpty() || !canvasRef.current) return;
    const trimmed = trimCanvas(canvasRef.current);
    setDrawPreview(trimmed);
  };

  // Submit Drawn Signature
  const handleConfirmDraw = async () => {
    if (!canvasRef.current) return;
    const finalData = drawPreview || trimCanvas(canvasRef.current);
    if (!finalData) return;

    if (saveToVault && onSaveToProfile) {
      try {
        await onSaveToProfile(finalData);
      } catch (e) {
        console.error("Failed to save signature to profile:", e);
        setSaveError("Your signature could not be saved to your profile. Untick \"Save to my Career Vault\" to use it on this document only, or try again.");
        return;
      }
    }

    onConfirm(finalData, saveToVault);
    onClose();
  };

  // Camera handling
  const startCamera = async () => {
    setIsCameraActive(true);
    setRawImage(null);
    setProcessedSignature(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1280 } } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera access error:", err);
      try {
        // Fallback to basic video stream
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (videoRef.current) {
          videoRef.current.srcObject = fallbackStream;
        }
      } catch (fallbackErr) {
        console.error("Camera completely unavailable:", fallbackErr);
        setIsCameraActive(false);
      }
    }
  };

  const stopCamera = () => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsCameraActive(false);
  };

  const capturePhoto = async () => {
    if (videoRef.current) {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth || 640;
      canvas.height = videoRef.current.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(videoRef.current, 0, 0);
      const dataUrl = canvas.toDataURL('image/png');
      stopCamera();
      setRawImage(dataUrl);
      await triggerProcessing(dataUrl, threshold, inkMode);
    }
  };

  // File Upload handling
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const dataUrl = event.target?.result as string;
        setRawImage(dataUrl);
        await triggerProcessing(dataUrl, threshold, inkMode);
      };
      reader.readAsDataURL(file);
    }
  };

  // Trigger background removal & enhancement
  const triggerProcessing = async (
    sourceUrl: string, 
    thresh: number, 
    mode: 'black' | 'blue' | 'original'
  ) => {
    setIsProcessing(true);
    try {
      const clean = await processSignatureImage(sourceUrl, thresh, mode);
      setProcessedSignature(clean);
    } catch (err) {
      console.error("Processing error:", err);
      setProcessedSignature(sourceUrl);
    } finally {
      setIsProcessing(false);
    }
  };

  // Re-run threshold changes on current image
  const handleThresholdChange = async (newVal: number) => {
    setThreshold(newVal);
    if (rawImage) {
      await triggerProcessing(rawImage, newVal, inkMode);
    }
  };

  const handleInkModeChange = async (newMode: 'black' | 'blue' | 'original') => {
    setInkMode(newMode);
    if (rawImage) {
      await triggerProcessing(rawImage, threshold, newMode);
    }
  };

  // Confirm and save processed signature (from Upload or Camera)
  const handleConfirmProcessed = async () => {
    const finalData = processedSignature || rawImage;
    if (!finalData) return;

    if (saveToVault && onSaveToProfile) {
      try {
        await onSaveToProfile(finalData);
      } catch (e) {
        console.error("Failed to save signature to profile:", e);
        setSaveError("Your signature could not be saved to your profile. Untick \"Save to my Career Vault\" to use it on this document only, or try again.");
        return;
      }
    }

    onConfirm(finalData, saveToVault);
    onClose();
  };

  // Confirm saved signature from profile
  const handleConfirmSaved = () => {
    if (savedSignature) {
      onConfirm(savedSignature, false);
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) { stopCamera(); onClose(); } }}>
      <DialogContent className="sm:max-w-[640px] max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
        <DialogHeader className="space-y-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 flex items-center justify-center text-primary">
                <PenTool className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Signature Suite
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500">
                  Draw, scan, or extract your signature with background removal
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>
        {saveError && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{saveError}</p>
        )}

        <Tabs value={activeTab} onValueChange={(val: any) => { stopCamera(); setActiveTab(val); }} className="w-full mt-3">
          <TabsList className="grid w-full grid-cols-4 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-2xl h-12">
            {savedSignature && (
              <TabsTrigger value="saved" className="rounded-xl font-bold text-xs flex gap-1.5 h-10 data-active:bg-white dark:data-active:bg-slate-900 shadow-sm">
                <BookmarkCheck className="h-3.5 w-3.5 text-emerald-500" /> Saved
              </TabsTrigger>
            )}
            <TabsTrigger value="draw" className="rounded-xl font-bold text-xs flex gap-1.5 h-10 data-active:bg-white dark:data-active:bg-slate-900 shadow-sm">
              <PenTool className="h-3.5 w-3.5" /> Draw
            </TabsTrigger>
            <TabsTrigger value="upload" className="rounded-xl font-bold text-xs flex gap-1.5 h-10 data-active:bg-white dark:data-active:bg-slate-900 shadow-sm">
              <Upload className="h-3.5 w-3.5" /> Upload
            </TabsTrigger>
            <TabsTrigger value="camera" className="rounded-xl font-bold text-xs flex gap-1.5 h-10 data-active:bg-white dark:data-active:bg-slate-900 shadow-sm" onClick={startCamera}>
              <Camera className="h-3.5 w-3.5" /> Camera
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: SAVED SIGNATURE QUICK USE */}
          {savedSignature && (
            <TabsContent value="saved" className="mt-4 space-y-4">
              <div className="p-6 rounded-3xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                  Primary Profile Signature
                </span>
                <div className="h-28 w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-center shadow-inner">
                  <img src={savedSignature} alt="Saved Signature" className="max-h-full max-w-full object-contain" />
                </div>
                <p className="text-xs text-slate-500 max-w-xs">
                  This signature is stored in your private Career Vault and ready to insert directly onto your document.
                </p>
              </div>

              <div className="flex gap-2">
                <Button 
                  onClick={handleConfirmSaved}
                  className="flex-1 rounded-2xl h-12 font-bold text-sm bg-primary hover:bg-primary/90 text-white shadow-lg gap-2"
                >
                  <FileCheck className="h-4 w-4" /> Insert Saved Signature
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setActiveTab('draw')}
                  className="rounded-2xl h-12 font-bold text-xs border-slate-200 dark:border-slate-800"
                >
                  Create New
                </Button>
              </div>
            </TabsContent>
          )}

          {/* TAB 2: DRAW SIGNATURE */}
          <TabsContent value="draw" className="mt-4 space-y-4">
            {/* Color & Pen Controls */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">Ink Color:</span>
                <button
                  type="button"
                  onClick={() => handleColorChange('#0f172a')}
                  className={cn(
                    "h-7 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border",
                    drawColor === '#0f172a' ? "bg-slate-900 text-white border-slate-900 shadow-sm" : "bg-slate-100 text-slate-700 border-slate-200"
                  )}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-black inline-block" /> Black
                </button>
                <button
                  type="button"
                  onClick={() => handleColorChange('#1e3a8a')}
                  className={cn(
                    "h-7 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border",
                    drawColor === '#1e3a8a' ? "bg-blue-900 text-white border-blue-900 shadow-sm" : "bg-slate-100 text-slate-700 border-slate-200"
                  )}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-800 inline-block" /> Navy
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-500">Stroke:</span>
                {[1.5, 2.5, 4.0].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPenWidth(w)}
                    className={cn(
                      "h-7 w-7 rounded-lg text-xs font-bold transition-all border flex items-center justify-center",
                      penWidth === w ? "bg-primary text-white border-primary" : "bg-slate-100 text-slate-700 border-slate-200"
                    )}
                  >
                    {w === 1.5 ? 'S' : w === 2.5 ? 'M' : 'L'}
                  </button>
                ))}
              </div>
            </div>

            {/* Drawing Canvas Area */}
            <div className="relative rounded-2xl bg-slate-50 dark:bg-slate-950 border-2 border-dashed border-slate-200 dark:border-slate-800 overflow-hidden shadow-inner flex flex-col items-center">
              <canvas 
                ref={setCanvasNode}
                className="w-full h-[220px] cursor-crosshair block touch-none" 
              />
              {!hasDrawn && (
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center text-slate-400 gap-1.5">
                  <PenTool className="h-6 w-6 stroke-1 text-slate-300" />
                  <p className="text-xs font-medium">Draw your signature with mouse, stylus, or touch</p>
                </div>
              )}
            </div>

            {/* Live Drawn Preview Box (Available before saving) */}
            {drawPreview && (
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/40 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-indigo-900 dark:text-indigo-300">
                  <span className="flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5" /> Signature Inspection & Preview
                  </span>
                  <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal">Auto-trimmed edges</span>
                </div>
                <div 
                  className="h-20 w-full rounded-xl flex items-center justify-center border border-indigo-200/50 p-2"
                  style={{
                    backgroundColor: '#ffffff',
                    backgroundImage: 'radial-gradient(#e2e8f0 1px, transparent 1px)',
                    backgroundSize: '12px 12px'
                  }}
                >
                  <img src={drawPreview} alt="Drawn Signature Preview" className="max-h-full max-w-full object-contain" />
                </div>
              </div>
            )}

            {/* Vault Checkbox */}
            <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1 select-none">
              <input
                type="checkbox"
                checked={saveToVault}
                onChange={(e) => setSaveToVault(e.target.checked)}
                className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4"
              />
              <span className="font-semibold">Save to my Career Vault for one-click signing in future</span>
            </label>

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleClearDraw} 
                disabled={!hasDrawn}
                className="rounded-xl font-bold h-11 px-4 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5 text-red-500" /> Clear
              </Button>

              <div className="flex items-center gap-2">
                {!drawPreview && hasDrawn && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleGenerateDrawPreview}
                    className="rounded-xl font-bold h-11 px-4 text-xs gap-1.5"
                  >
                    <Eye className="h-3.5 w-3.5 text-primary" /> Preview Signature
                  </Button>
                )}

                <Button 
                  size="sm" 
                  onClick={handleConfirmDraw} 
                  disabled={!hasDrawn}
                  className="rounded-2xl font-bold h-11 px-6 text-sm bg-primary hover:bg-primary/90 text-white shadow-lg gap-2"
                >
                  <Check className="h-4 w-4" /> Add Signature to Document
                </Button>
              </div>
            </div>
          </TabsContent>

          {/* TAB 3: UPLOAD SIGNATURE IMAGE */}
          <TabsContent value="upload" className="mt-4 space-y-4">
            {!rawImage ? (
              <div 
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-[240px] border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors p-6 text-center group"
              >
                <div className="bg-primary/10 p-4 rounded-2xl mb-3 group-hover:scale-105 transition-transform">
                  <Upload className="h-8 w-8 text-primary" />
                </div>
                <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                  Click to upload signature photo or scan
                </p>
                <p className="text-xs text-slate-400 mt-1 uppercase font-bold tracking-widest">
                  PNG, JPG, HEIC or WEBP supported
                </p>
                <p className="text-[11px] text-slate-400 mt-2 max-w-xs">
                  We will automatically remove paper background and extract clean signature ink.
                </p>
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept="image/*" 
                  onChange={handleFileUpload}
                />
              </div>
            ) : (
              /* PREVIEW & ADJUSTMENT STAGE FOR UPLOADED / SCANNED SIGNATURE */
              <div className="space-y-4 animate-fade-in">
                {/* Inspection Stage with Checkered Transparency Grid */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Eye className="h-3.5 w-3.5 text-primary" /> Signature Preview (Before Saving)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowOriginal(!showOriginal)}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white underline"
                      >
                        {showOriginal ? 'Show Processed' : 'Show Original Photo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewBackground(previewBackground === 'checkered' ? 'white' : 'checkered')}
                        className="text-[11px] font-bold text-primary px-2 py-0.5 rounded bg-primary/10"
                      >
                        {previewBackground === 'checkered' ? 'Grid View' : 'White Paper'}
                      </button>
                    </div>
                  </div>

                  <div 
                    className="relative w-full h-[220px] rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center p-4 overflow-hidden shadow-inner"
                    style={{
                      backgroundColor: previewBackground === 'white' ? '#ffffff' : '#f8fafc',
                      backgroundImage: previewBackground === 'checkered' 
                        ? 'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)'
                        : 'none',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px'
                    }}
                  >
                    {isProcessing ? (
                      <div className="flex flex-col items-center justify-center gap-2 text-primary">
                        <Loader2 className="h-8 w-8 animate-spin" />
                        <span className="text-xs font-bold">Removing background & enhancing ink...</span>
                      </div>
                    ) : (
                      <img 
                        src={showOriginal ? rawImage : (processedSignature || rawImage)} 
                        alt="Signature Preview" 
                        className="max-h-full max-w-full object-contain filter drop-shadow-sm" 
                      />
                    )}

                    <div className="absolute bottom-2 left-3 bg-black/60 backdrop-blur-sm text-white text-[10px] px-2 py-0.5 rounded-full font-mono">
                      {showOriginal ? 'Original Photo' : 'Background Removed (Transparent)'}
                    </div>
                  </div>
                </div>

                {/* Processing Controls: Sensitivity & Ink Options */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <Sliders className="h-3.5 w-3.5 text-slate-500" /> Background Removal Sensitivity
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{threshold} / 255</span>
                  </div>
                  
                  <input
                    type="range"
                    min="140"
                    max="245"
                    step="5"
                    value={threshold}
                    onChange={(e) => handleThresholdChange(Number(e.target.value))}
                    className="w-full accent-primary h-2 bg-slate-200 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-medium">
                    <span>Darker Paper / Dim Room</span>
                    <span>Standard</span>
                    <span>Bright Paper</span>
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-400">Ink Color:</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleInkModeChange('black')}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-bold transition-all border",
                          inkMode === 'black' ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
                        )}
                      >
                        Deep Black
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInkModeChange('blue')}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-bold transition-all border",
                          inkMode === 'blue' ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-700 border-slate-200"
                        )}
                      >
                        Executive Blue
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInkModeChange('original')}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-bold transition-all border",
                          inkMode === 'original' ? "bg-slate-200 text-slate-900 border-slate-300" : "bg-white text-slate-700 border-slate-200"
                        )}
                      >
                        Original
                      </button>
                    </div>
                  </div>
                </div>

                {/* Vault Save Option */}
                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveToVault}
                    onChange={(e) => setSaveToVault(e.target.checked)}
                    className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4"
                  />
                  <span className="font-semibold">Save to my Career Vault for future one-click signing</span>
                </label>

                {/* Action Buttons */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => { setRawImage(null); setProcessedSignature(null); }}
                    className="rounded-xl font-bold h-11 px-4 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Choose Different
                  </Button>

                  <Button 
                    size="sm" 
                    onClick={handleConfirmProcessed} 
                    disabled={isProcessing || !processedSignature}
                    className="rounded-2xl font-bold h-11 px-6 text-sm bg-primary hover:bg-primary/90 text-white shadow-lg gap-2"
                  >
                    <Check className="h-4 w-4" /> Add Signature to Document
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>

          {/* TAB 4: CAMERA CAPTURE */}
          <TabsContent value="camera" className="mt-4 space-y-4">
            {!rawImage ? (
              <div className="space-y-4">
                <div className="relative w-full h-[280px] bg-black rounded-2xl overflow-hidden flex items-center justify-center shadow-xl">
                  <video 
                    ref={videoRef} 
                    autoPlay 
                    playsInline 
                    muted
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 pointer-events-none border-2 border-dashed border-white/40 m-6 rounded-2xl flex items-center justify-center">
                    <p className="text-[11px] font-bold text-white/70 bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">
                      Align signature inside box with good lighting
                    </p>
                  </div>
                  <div className="absolute inset-x-0 bottom-4 flex justify-center">
                    <Button 
                      onClick={capturePhoto} 
                      className="h-16 w-16 rounded-full shadow-2xl bg-white text-primary hover:bg-white/90 p-0 flex items-center justify-center"
                    >
                      <div className="h-12 w-12 rounded-full border-4 border-primary" />
                    </Button>
                  </div>
                </div>
                <p className="text-center text-xs text-slate-400">
                  Sign on a plain white paper, hold steady, and press the capture button.
                </p>
              </div>
            ) : (
              /* CAMERA INSPECTION & ADJUSTMENT STAGE (Identical inspection before saving) */
              <div className="space-y-4 animate-fade-in">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Eye className="h-3.5 w-3.5 text-primary" /> Captured Signature Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOriginal(!showOriginal)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white underline"
                    >
                      {showOriginal ? 'Show Processed' : 'Show Original Photo'}
                    </button>
                  </div>

                  <div 
                    className="relative w-full h-[220px] rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center p-4 overflow-hidden shadow-inner"
                    style={{
                      backgroundImage: 'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px'
                    }}
                  >
                    {isProcessing ? (
                      <div className="flex flex-col items-center justify-center gap-2 text-primary">
                        <Loader2 className="h-8 w-8 animate-spin" />
                        <span className="text-xs font-bold">Extracting transparent signature...</span>
                      </div>
                    ) : (
                      <img 
                        src={showOriginal ? rawImage : (processedSignature || rawImage)} 
                        alt="Captured Signature Preview" 
                        className="max-h-full max-w-full object-contain filter drop-shadow-sm" 
                      />
                    )}
                  </div>
                </div>

                {/* Sensitivity Slider */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <Sliders className="h-3.5 w-3.5 text-slate-500" /> Background Removal Sensitivity
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{threshold} / 255</span>
                  </div>
                  <input
                    type="range"
                    min="140"
                    max="245"
                    step="5"
                    value={threshold}
                    onChange={(e) => handleThresholdChange(Number(e.target.value))}
                    className="w-full accent-primary h-2 bg-slate-200 rounded-lg cursor-pointer"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveToVault}
                    onChange={(e) => setSaveToVault(e.target.checked)}
                    className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4"
                  />
                  <span className="font-semibold">Save to my Career Vault for future one-click signing</span>
                </label>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => { setRawImage(null); setProcessedSignature(null); startCamera(); }}
                    className="rounded-xl font-bold h-11 px-4 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Retake Photo
                  </Button>

                  <Button 
                    size="sm" 
                    onClick={handleConfirmProcessed} 
                    disabled={isProcessing || !processedSignature}
                    className="rounded-2xl font-bold h-11 px-6 text-sm bg-primary hover:bg-primary/90 text-white shadow-lg gap-2"
                  >
                    <Check className="h-4 w-4" /> Add Signature to Document
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
