import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/utils';

interface MarkProps {
  className?: string;
  /** "light" for pale backgrounds, "dark" for evergreen brand surfaces. */
  tone?: 'light' | 'dark';
  /** Compact keeps the mark to one short line, for tight spaces. */
  compact?: boolean;
}

/** The ProEase Labs badge, also used on its own in the footer and sign-in. */
export function ProEaseLabsBadge({ className }: { className?: string; tone?: 'light' | 'dark' }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}icons/proease-labs-mark.png`}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn('h-7 w-7 shrink-0 select-none rounded-full', className)}
    />
  );
}

/**
 * "Proud product of ProEase Labs™" trademark. Shown in the app footer, on the
 * sign-in screen and on access screens so every visitor sees who built the app.
 */
export function ProEaseLabsMark({ className, tone = 'light', compact = false }: MarkProps) {
  const dark = tone === 'dark';
  return (
    <div
      role="note"
      aria-label="A proud product of ProEase Labs"
      className={cn('inline-flex items-center gap-2.5', className)}
    >
      <ProEaseLabsBadge tone={tone} className={compact ? 'h-6 w-6' : undefined} />
      <span className="leading-tight">
        {!compact && (
          <span className={cn('block text-[10px] font-medium ', dark ? 'text-brass-200/80' : 'text-slate-500')}>
            A proud product of
          </span>
        )}
        <span className={cn('block text-sm font-semibold tracking-tight', dark ? 'text-white' : 'text-slate-900')}>
          {compact && <span className={cn('font-normal', dark ? 'text-brass-200/80' : 'text-slate-500')}>Proud product of </span>}
          ProEase Labs<sup className={cn('ml-0.5 text-[9px] font-medium', dark ? 'text-brass-300' : 'text-brass-600')}>™</sup>
        </span>
      </span>
    </div>
  );
}

/** The app's own logo. The artwork lives in one file (public/brand/logo.svg); replace that file to change it everywhere. */
export function CareerAdvisorLogo({ className }: { className?: string }) {
  return <img src={BRAND.logoUrl} alt="" aria-hidden="true" draggable={false} className={cn('h-10 w-10 shrink-0 select-none', className)} />;
}

/** Footer carried on every signed-in screen. */
export function AppFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="no-print mt-auto border-t border-slate-200 bg-white/70">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 pb-24 pt-5 text-center sm:flex-row sm:px-8 sm:pb-5 sm:text-left">
        <ProEaseLabsMark />
        <p className="text-xs leading-relaxed text-slate-500">
          ProEase Career Advisor · © {year} ProEase Labs. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
