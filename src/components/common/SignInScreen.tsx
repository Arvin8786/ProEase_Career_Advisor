import { ArrowRight, BriefcaseBusiness, FileText, Layers3, PenTool, Sparkles } from 'lucide-react';

interface Props {
  onSignIn: () => Promise<void>;
  isSigningIn: boolean;
  error: string;
}

export function SignInScreen({ onSignIn, isSigningIn, error }: Props) {
  return (
    <main className="flex min-h-dvh bg-white">
      <section className="relative hidden w-[52%] flex-col justify-between overflow-hidden bg-slate-950 p-12 text-white lg:flex xl:p-16">
        <div className="pointer-events-none absolute -left-24 -top-40 h-[600px] w-[600px] rounded-full bg-indigo-600/25 blur-[100px]" />
        <div className="relative flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500"><PenTool className="h-6 w-6" /></span><span className="text-2xl font-semibold tracking-tight">ProEase</span></div>
        <div className="relative my-16 max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-indigo-200"><Sparkles className="h-3.5 w-3.5" />A little clarity. A lot of possibility.</span>
          <h1 className="mt-7 text-5xl font-semibold leading-[1.12] tracking-tight xl:text-6xl">Make room for<br /><span className="text-indigo-300">your next chapter.</span></h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-slate-400">Your experience has a story. Bring it together in a workspace built for where you want to go next.</p>
          <div className="mt-10 space-y-5">
            {[{ icon: FileText, title: 'Documents that open doors', detail: 'Resumes, cover letters, and everything in between.' }, { icon: BriefcaseBusiness, title: 'Your career, all together', detail: 'Keep your experience and important documents organized.' }, { icon: Layers3, title: 'Progress with a clear direction', detail: 'Build your profile and prepare for your next opportunity.' }].map(item => <div key={item.title} className="flex items-start gap-4"><div className="rounded-xl bg-white/5 p-2.5 text-indigo-300"><item.icon className="h-5 w-5" /></div><div><p className="text-sm font-medium">{item.title}</p><p className="mt-1 text-sm leading-relaxed text-slate-500">{item.detail}</p></div></div>)}
          </div>
        </div>
        <p className="relative text-xs text-slate-500">A workspace for the way your career moves.</p>
      </section>
      <section className="flex flex-1 flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2.5 lg:invisible"><span className="rounded-xl bg-indigo-600 p-2.5 text-white"><PenTool className="h-5 w-5" /></span><span className="text-xl font-semibold tracking-tight">ProEase</span></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-16">
          <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><BriefcaseBusiness className="h-6 w-6" /></div>
          <p className="text-sm font-semibold text-indigo-600">Your career workspace</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">Welcome to ProEase</h2>
          <p className="mt-4 text-base leading-relaxed text-slate-500">Sign in to pick up where you left off.<br />Your next step starts here.</p>
          <button onClick={onSignIn} disabled={isSigningIn} className="mt-9 flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm shadow-indigo-100 transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-500 disabled:cursor-wait disabled:opacity-60">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.06.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.05v2.59A10 10 0 0 0 12 22ZM6.39 13.91A6 6 0 0 1 6.08 12c0-.66.11-1.3.31-1.91V7.5H3.05A10 10 0 0 0 2 12c0 1.61.38 3.14 1.05 4.5l3.34-2.59ZM12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.64 9.64 0 0 0 12 2a10 10 0 0 0-8.95 5.5l3.34 2.59C7.18 7.72 9.39 5.96 12 5.96Z" /></svg>
            {isSigningIn ? 'Signing in…' : 'Sign in with Google'}<ArrowRight aria-hidden="true" className="ml-auto h-4 w-4" />
          </button>
          {error && <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700">{error}</p>}
          <p className="mt-5 text-center text-xs leading-relaxed text-slate-400">One Google account. Your complete workspace.</p>
        </div>
        <p className="text-center text-xs text-slate-400">Made for your next move.</p>
      </section>
    </main>
  );
}
