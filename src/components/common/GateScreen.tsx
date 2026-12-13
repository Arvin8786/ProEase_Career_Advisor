import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';
import { CareerAdvisorLogo, ProEaseLabsMark } from '@/components/brand/ProEaseLabsMark';

interface GateScreenProps {
  icon: LucideIcon;
  /** brand: welcome and access screens; danger: blocked or unauthorized. */
  tone?: 'brand' | 'danger';
  eyebrow?: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
}

/** Full-page screen shown before the workspace opens (access, trial, blocks). */
export function GateScreen({ icon: Icon, tone = 'brand', eyebrow, title, children, actions }: GateScreenProps) {
  return (
    <main className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center gap-3 px-6 py-5 sm:px-10">
        <CareerAdvisorLogo className="h-9 w-9" />
        <span className="leading-none">
          <span className="block font-display text-lg font-semibold tracking-tight text-slate-900">ProEase</span>
          <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-brass-600">Career Advisor</span>
        </span>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 pb-10">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift"
        >
          <div className={cn('h-1.5', tone === 'danger' ? 'bg-red-600' : 'brass-rule')} />
          <div className="space-y-6 p-7 text-center sm:p-9">
            <span className={cn('mx-auto flex h-14 w-14 items-center justify-center rounded-2xl', tone === 'danger' ? 'bg-red-50 text-red-600' : 'bg-evergreen-50 text-evergreen-700')}>
              <Icon className="h-7 w-7" />
            </span>
            <div className="space-y-3">
              {eyebrow && <p className={cn('text-xs font-semibold uppercase tracking-[0.18em]', tone === 'danger' ? 'text-red-600' : 'text-brass-600')}>{eyebrow}</p>}
              <h1 className="font-display text-3xl leading-tight text-slate-900">{title}</h1>
              <div className="text-sm leading-relaxed text-slate-600 sm:text-base">{children}</div>
            </div>
            <div className="flex flex-col gap-2.5">{actions}</div>
          </div>
        </motion.section>
      </div>
      <footer className="flex justify-center border-t border-slate-200 px-4 py-5">
        <ProEaseLabsMark />
      </footer>
    </main>
  );
}
