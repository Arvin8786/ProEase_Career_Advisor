import React from 'react';
import { GripHorizontal, Minus, Plus, Move, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One item the user placed on a page (text or signature). The move handle
 * floats above the item, so the text itself starts exactly at the item's
 * position: what you see on screen is where it lands in the downloaded PDF.
 */

/** Gap between an item's top-left corner and its text, in CSS pixels. Used by the PDF export. */
export const OVERLAY_TEXT_INSET = { left: 4, top: 2 };

export interface OverlayItemData {
  id: string;
  type: 'text' | 'signature';
  x: number;
  y: number;
  width?: number;
  height?: number;
  content: string;
  fontSize?: number;
  letterSpacing?: number;
  lineHeight?: number;
  fontWeight?: string;
  fontStyle?: string;
}

interface Props {
  el: OverlayItemData;
  isSelected: boolean;
  isDragging: boolean;
  isResizing: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, updates: Partial<OverlayItemData>) => void;
  onRemove: (id: string) => void;
  onStartDrag: (e: React.PointerEvent, el: any) => void;
  onStartResize: (e: React.PointerEvent, el: any) => void;
  onAdjustSignatureWidth: (id: string, delta: number) => void;
  onSetSignaturePreset: (id: string, width: number) => void;
}

export function EditorOverlayItem({
  el, isSelected, isDragging, isResizing, onSelect, onUpdate, onRemove,
  onStartDrag, onStartResize, onAdjustSignatureWidth, onSetSignaturePreset,
}: Props) {
  const showTools = isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100';
  const deleteButton = (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onRemove(el.id); }}
      className={cn('absolute -top-3 -right-3 z-50 h-6 w-6 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg border-2 border-white transition-opacity', showTools)}
      title={el.type === 'text' ? 'Delete text' : 'Delete signature'}
      aria-label={el.type === 'text' ? 'Delete text' : 'Delete signature'}
    >
      <X className="h-3.5 w-3.5 stroke-[2.5]" />
    </button>
  );

  return (
    <div
      data-overlay-id={el.id}
      onClick={(e) => { e.stopPropagation(); onSelect(el.id); }}
      style={{ position: 'absolute', left: `${el.x}%`, top: `${el.y}%`, zIndex: isSelected ? 40 : 20, touchAction: 'none' }}
      className={cn(
        'group select-none rounded',
        isSelected ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-primary/50',
        isDragging && 'opacity-90',
      )}
    >
      {el.type === 'text' ? (
        <div className="relative">
          <div
            onPointerDown={(e) => onStartDrag(e, el)}
            className={cn('absolute bottom-full left-0 mb-0.5 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground text-[10px] font-bold cursor-grab active:cursor-grabbing whitespace-nowrap shadow transition-opacity', showTools)}
            title="Drag to move"
          >
            <GripHorizontal className="h-3 w-3" /> Move
          </div>
          <textarea
            rows={Math.max(1, (el.content || '').split('\n').length)}
            value={el.content}
            onChange={(e) => onUpdate(el.id, { content: e.target.value })}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onSelect(el.id); }}
            aria-label="Text on the document"
            style={{
              fontSize: `${el.fontSize || 13}px`,
              fontWeight: el.fontWeight || 'normal',
              fontStyle: el.fontStyle || 'normal',
              letterSpacing: `${el.letterSpacing || 0}px`,
              lineHeight: 1.25,
              resize: 'none',
              overflow: 'hidden',
              whiteSpace: 'pre',
              width: `${Math.max(48, Math.min(640, Math.max(...(el.content || 'xxxx').split('\n').map(l => l.length)) * (el.fontSize || 13) * 0.52 + 14))}px`,
              padding: `${OVERLAY_TEXT_INSET.top}px ${OVERLAY_TEXT_INSET.left}px`,
              margin: 0,
              border: 'none',
              outline: 'none',
              color: '#0f172a',
              fontFamily: 'Helvetica, Arial, sans-serif',
            }}
            className="block bg-sky-100/60 focus:bg-sky-100 rounded-sm"
          />
          {deleteButton}
        </div>
      ) : (
        <div
          className="relative"
          onPointerDown={(e) => onStartDrag(e, el)}
          style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
          title="Drag to move signature"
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
              className="absolute -top-10 left-1/2 -translate-x-1/2 bg-slate-950/95 text-white px-2 py-1 rounded-xl shadow border border-white/20 flex items-center gap-1.5 z-50 whitespace-nowrap"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-[10px] font-mono text-white/60 pl-1">{el.width || 140}px</span>
              <button type="button" onClick={() => onAdjustSignatureWidth(el.id, -20)} className="h-5 w-5 rounded hover:bg-white/25 flex items-center justify-center" title="Smaller"><Minus className="h-3 w-3" /></button>
              <button type="button" onClick={() => onAdjustSignatureWidth(el.id, 20)} className="h-5 w-5 rounded hover:bg-white/25 flex items-center justify-center" title="Larger"><Plus className="h-3 w-3" /></button>
              <div className="h-3 w-[1px] bg-white/20 mx-0.5" />
              {([['S', 110], ['M', 160], ['L', 230]] as const).map(([label, w]) => (
                <button key={label} type="button" onClick={() => onSetSignaturePreset(el.id, w)} className="px-1.5 py-0.5 rounded text-[10px] font-bold hover:bg-white/20">{label}</button>
              ))}
            </div>
          )}
          {isSelected && (
            <div
              onPointerDown={(e) => onStartResize(e, el)}
              className={cn('absolute -bottom-2.5 -right-2.5 h-6 w-6 rounded-full bg-primary text-white shadow-xl border-2 border-white flex items-center justify-center cursor-se-resize z-50', isResizing && 'scale-110')}
              title="Drag to resize"
            >
              <Move className="h-3 w-3 stroke-[2.5] rotate-45" />
            </div>
          )}
          {deleteButton}
        </div>
      )}
    </div>
  );
}
