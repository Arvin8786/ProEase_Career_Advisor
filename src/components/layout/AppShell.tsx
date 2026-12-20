import { useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { LayoutDashboard, FileText, Briefcase, Mic2, LogOut, ShieldCheck, UserCircle, MessageSquare, Menu, X } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { AppFooter, CareerAdvisorLogo } from '@/components/brand/ProEaseLabsMark';
import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/utils';
import { navGroups } from '@/lib/navigation';
import type { UserProfile } from '@/types';

export interface AppShellProps {
  user: Pick<User, 'displayName' | 'photoURL'>;
  profile: UserProfile | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
  children: ReactNode;
  /** Floating widgets rendered after the page (assistant, reminders). */
  extras?: ReactNode;
}

const ICONS = {
  overview: LayoutDashboard, documents: FileText, interview: Mic2, career: Briefcase, profile: UserCircle, admin: ShieldCheck,
} as const;

/**
 * Page frame for every signed-in screen: a fixed sidebar on large screens,
 * a compact top bar with a bottom tab bar on phones, and one content column.
 */
export function AppShell({ user, profile, activeTab, setActiveTab, onLogout, children, extras }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const groups = navGroups(!!profile?.isAdmin);
  const name = user.displayName || profile?.displayName || 'Your account';
  const go = (id: string) => { setActiveTab(id); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'instant' }); };
  const askAdvisor = () => { setMenuOpen(false); window.dispatchEvent(new CustomEvent('open_ai_chatbot')); };

  const NavList = ({ onDark = true }: { onDark?: boolean }) => (
    <nav aria-label="Main navigation" className="flex flex-col gap-6">
      {groups.map(group => (
        <div key={group.label}>
          <p className="mb-2 px-3 text-xs font-medium text-evergreen-200/60">{group.label}</p>
          <ul className="space-y-1">
            {group.items.map(item => {
              const active = activeTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brass-300',
                      active ? 'bg-white/12 text-white' : 'text-evergreen-100/75 hover:bg-white/6 hover:text-white',
                      !onDark && 'text-slate-700'
                    )}
                  >
                    {(() => { const Icon = ICONS[item.id]; return <Icon className={cn('h-[18px] w-[18px]', active ? 'text-brass-300' : 'text-evergreen-200/70')} />; })()}
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const Account = () => (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <Button type="button" variant="outline" onClick={askAdvisor} className="h-10 w-full justify-start gap-2 border-white/15 bg-white/5 text-sm text-white hover:bg-white/10 hover:text-white"><MessageSquare className="h-4 w-4 text-brass-300" />Ask the advisor</Button>
      <div className="flex items-center gap-3 px-1">
        <Avatar className="h-9 w-9" title={name}>
          <AvatarImage src={user.photoURL || ''} alt={name} />
          <AvatarFallback className="bg-evergreen-800 text-xs font-semibold text-brass-100">{name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">{name}</span>
        <Button type="button" variant="ghost" size="icon" onClick={onLogout} aria-label="Sign out" title="Sign out" className="h-9 w-9 text-evergreen-100/70 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /></Button>
      </div>
    </div>
  );

  const Brand = () => (
    <button type="button" onClick={() => go('overview')} aria-label={`${BRAND.name} ${BRAND.product} home`} className="flex items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass-300">
      <CareerAdvisorLogo className="h-9 w-9" />
      <span className="leading-tight">
        <span className="block text-base font-semibold tracking-tight text-white">{BRAND.name}</span>
        <span className="block text-xs text-evergreen-200/70">{BRAND.product}</span>
      </span>
    </button>
  );

  return (
    <div className="min-h-dvh bg-background text-foreground lg:pl-64">
      {/* Large screens: fixed sidebar */}
      <aside className="no-print brand-surface fixed inset-y-0 left-0 z-40 hidden w-64 flex-col gap-8 px-4 py-6 lg:flex">
        <div className="px-2"><Brand /></div>
        <div className="flex-1 overflow-y-auto"><NavList /></div>
        <Account />
      </aside>

      {/* Phones and tablets: top bar with a menu */}
      <header className="no-print brand-surface sticky top-0 z-40 flex h-14 items-center justify-between px-4 lg:hidden">
        <Brand />
        <Button type="button" variant="ghost" size="icon" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={() => setMenuOpen(o => !o)} className="h-10 w-10 text-white hover:bg-white/10 hover:text-white">
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
      </header>
      {menuOpen && (
        <div id="mobile-menu" className="no-print brand-surface fixed inset-x-0 bottom-0 top-14 z-30 flex flex-col gap-6 overflow-y-auto px-4 py-5 lg:hidden">
          <NavList />
          <Account />
        </div>
      )}

      <div className="flex min-h-dvh flex-col lg:min-h-screen">
        <main className={cn('mx-auto w-full flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10', activeTab === 'documents' ? 'max-w-[1500px]' : 'max-w-6xl')}>
          {children}
        </main>
        <AppFooter />
      </div>
      {extras}
    </div>
  );
}
