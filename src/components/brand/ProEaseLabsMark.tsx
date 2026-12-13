import { cn } from '@/lib/utils';

interface MarkProps {
  className?: string;
  /** "light" for pale backgrounds, "dark" for evergreen brand surfaces. */
  tone?: 'light' | 'dark';
  /** Compact keeps the mark to one short line, for tight spaces. */
  compact?: boolean;
}

/** The ProEase Labs badge, also used on its own in the footer and sign-in. */
export function ProEaseLabsBadge({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'dark' }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect x="1" y="1" width="30" height="30" rx="8" fill={tone === 'dark' ? '#f5ead2' : '#08221d'} />
      <path
        d="M10 22V10h6.2c2.8 0 4.6 1.7 4.6 4.1s-1.8 4.1-4.6 4.1H13.4"
        fill="none"
        stroke={tone === 'dark' ? '#08221d' : '#ddb76e'}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.5" cy="22" r="2" fill={tone === 'dark' ? '#1d6d5b' : '#7bbfac'} />
    </svg>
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
          <span className={cn('block text-[10px] font-medium uppercase tracking-[0.16em]', dark ? 'text-brass-200/80' : 'text-slate-500')}>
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

/** The app's own logo: an evergreen compass tile with a brass needle. */
export function CareerAdvisorLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={cn('h-10 w-10 shrink-0', className)}>
      <rect width="40" height="40" rx="10" fill="#1d6d5b" />
      <rect x="0.5" y="0.5" width="39" height="39" rx="9.5" fill="none" stroke="#ffffff" strokeOpacity="0.12" />
      <circle cx="20" cy="20" r="10.5" fill="none" stroke="#d6ece5" strokeOpacity="0.55" strokeWidth="1.5" />
      <path d="M24.8 15.2 21.6 21.6 15.2 24.8 18.4 18.4Z" fill="#ddb76e" />
      <circle cx="20" cy="20" r="1.6" fill="#08221d" />
    </svg>
  );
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
