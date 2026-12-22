import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SegmentedItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  /** Small number shown after the label. */
  count?: number;
}

/** The one tab strip used wherever a page switches between sections. */
export function Segmented<T extends string>({ items, value, onChange, label, className }: {
  items: SegmentedItem<T>[]; value: T; onChange: (id: T) => void; label: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('inline-flex max-w-full flex-wrap rounded-lg border border-slate-200 bg-white p-1', className)}>
      {items.map(item => {
        const active = item.id === value;
        return (
          <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => onChange(item.id)}
            className={cn('flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-evergreen-500', active ? 'bg-primary text-primary-foreground' : 'text-slate-600 hover:bg-slate-100')}>
            {item.icon && <item.icon className="h-4 w-4" />}
            {item.label}
            {!!item.count && <span className={cn('rounded-full px-1.5 text-xs', active ? 'bg-white/20' : 'bg-slate-100 text-slate-600')}>{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
