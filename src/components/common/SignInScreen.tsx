import { ArrowRight, BriefcaseBusiness, Compass, FileText, Mic2 } from 'lucide-react';
import { CareerAdvisorLogo, ProEaseLabsMark } from '@/components/brand/ProEaseLabsMark';

interface Props {
  onSignIn: () => Promise<void>;
  isSigningIn: boolean;
  error: string;
}

const highlights = [
  { icon: FileText, title: 'Documents that open doors', detail: 'Resumes, cover letters and career papers, ready to send.' },
  { icon: BriefcaseBusiness, title: 'Your career in one vault', detail: 'Experience, certificates and signatures kept together.' },
  { icon: Mic2, title: 'Interview practice with feedback', detail: 'Rehearse answers and walk in prepared.' },
];

export function SignInScreen({ onSignIn, isSigningIn, error }: Props) {
  return (
    <main className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <section className="brand-surface relative flex flex-col justify-between overflow-hidden px-6 pb-10 pt-8 text-white sm:px-10 lg:w-[54%] lg:p-14 xl:p-16">
        <div aria-hidden="true" className="pointer-events-none absolute -right-32 top-1/3 h-[420px] w-[420px] rounded-full border border-brass-300/15" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 top-[42%] h-[260px] w-[260px] rounded-full border border-brass-300/10" />
        <div className="relative flex items-center gap-3">
          <CareerAdvisorLogo />
          <span className="leading-none">
            <span className="block font-display text-2xl font-semibold tracking-tight">ProEase</span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-brass-200/90">Career Advisor</span>
          </span>
        </div>

        <div className="relative mt-10 max-w-xl lg:my-14">
          <span className="inline-flex items-center gap-2 rounded-full border border-brass-300/30 bg-brass-300/10 px-3 py-1.5 text-xs font-medium text-brass-100">
            <Compass className="h-3.5 w-3.5" />Guidance for every career move
          </span>
          <h1 className="font-display mt-6 text-4xl leading-[1.08] text-white sm:text-5xl xl:text-6xl">
            Plan your next role
            <span className="block italic text-brass-200">with a trusted advisor.</span>
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-evergreen-100/75 sm:text-lg">
            Build polished documents, keep your career records in order, and prepare for interviews in one calm workspace.
          </p>
          <ul className="mt-9 hidden space-y-5 sm:block">
            {highlights.map(item => (
              <li key={item.title} className="flex items-start gap-4">
                <span className="rounded-lg bg-white/5 p-2.5 text-brass-200 ring-1 ring-white/10"><item.icon className="h-5 w-5" /></span>
                <span>
                  <span className="block text-sm font-medium text-white">{item.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-evergreen-100/60">{item.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <ProEaseLabsMark tone="dark" className="relative hidden lg:inline-flex" />
      </section>

      <section className="flex flex-1 flex-col px-6 py-10 sm:px-12">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-600">Welcome back</p>
          <h2 className="font-display mt-3 text-3xl text-slate-900 sm:text-4xl">Sign in to your workspace</h2>
          <p className="mt-4 text-base leading-relaxed text-slate-500">Pick up where you left off. Your documents and progress are waiting.</p>
          <button
            onClick={onSignIn}
            disabled={isSigningIn}
            className="mt-9 flex h-12 w-full items-center justify-center gap-3 rounded-lg bg-evergreen-700 px-4 text-sm font-semibold text-white shadow-lift transition-colors hover:bg-evergreen-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-evergreen-500 disabled:cursor-wait disabled:opacity-60"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.06.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.05v2.59A10 10 0 0 0 12 22ZM6.39 13.91A6 6 0 0 1 6.08 12c0-.66.11-1.3.31-1.91V7.5H3.05A10 10 0 0 0 2 12c0 1.61.38 3.14 1.05 4.5l3.34-2.59ZM12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.64 9.64 0 0 0 12 2a10 10 0 0 0-8.95 5.5l3.34 2.59C7.18 7.72 9.39 5.96 12 5.96Z" /></svg>
            {isSigningIn ? 'Signing in…' : 'Continue with Google'}<ArrowRight aria-hidden="true" className="ml-auto h-4 w-4" />
          </button>
          {error && <p role="alert" className="mt-4 rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700">{error}</p>}
          <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">Access is by invitation. New accounts can request access after signing in.</p>
        </div>
        <div className="mx-auto mt-10 flex w-full max-w-sm flex-col items-center gap-2 border-t border-slate-200 pt-6 lg:hidden">
          <ProEaseLabsMark />
        </div>
        <p className="mt-6 text-center text-xs text-slate-400">© {new Date().getFullYear()} ProEase Labs. All rights reserved.</p>
      </section>
    </main>
  );
}
