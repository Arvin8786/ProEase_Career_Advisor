import * as React from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

type Tone = 'evergreen' | 'brass' | 'plum' | 'neutral' | 'danger';

const TONES: Record<Tone, string> = {
  evergreen: 'bg-evergreen-50 text-evergreen-700',
  brass: 'bg-brass-50 text-brass-700',
  plum: 'bg-violet-50 text-violet-700',
  neutral: 'bg-slate-100 text-slate-600',
  danger: 'bg-red-50 text-red-700',
};

export interface ProductCardProps {
  title: string;
  /** One short sentence saying what this is or what it does. */
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  /** Small label at the top right, such as a status or a count. */
  badge?: React.ReactNode;
  /** Small facts shown under the description. */
  meta?: React.ReactNode;
  /** Buttons or links at the bottom. */
  actions?: React.ReactNode;
  /** Makes the whole card a button. */
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}

/**
 * The one card used for every product, tool, document and summary tile:
 * icon tile, title, one-line description, optional facts and actions.
 */
export function ProductCard({ title, description, icon: Icon, tone = 'evergreen', badge, meta, actions, onClick, className, children }: ProductCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        {Icon ? <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TONES[tone])}><Icon className="h-5 w-5" /></span> : <span />}
        {badge ? <span className="shrink-0 text-xs font-medium text-slate-500">{badge}</span> : onClick ? <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-1" /> : null}
      </div>
      <div className="mt-4 min-w-0 space-y-1">
        <h3 className="text-base font-semibold leading-snug text-slate-900">{title}</h3>
        {description && <p className="text-sm leading-relaxed text-slate-600">{description}</p>}
      </div>
      {meta && <div className="mt-3 text-xs text-slate-500">{meta}</div>}
      {children}
      {actions && <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">{actions}</div>}
    </>
  );
  const shell = cn('group flex flex-col p-5 text-left', onClick ? 'pe-card-interactive w-full' : 'pe-card', className);
  return onClick && !actions
    ? <button type="button" onClick={onClick} className={shell}>{body}</button>
    : <div className={shell}>{body}</div>;
}
