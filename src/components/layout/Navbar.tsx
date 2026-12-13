import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LayoutDashboard, FileText, Briefcase, Mic2, LogOut, Menu, X, ShieldCheck, UserCircle, MessageSquare } from 'lucide-react';
import { CareerAdvisorLogo } from '@/components/brand/ProEaseLabsMark';
import { cn } from '@/lib/utils';
import type { UserProfile } from '@/types';

interface NavbarProps {
  user: User;
  profile: UserProfile | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
}

export function Navbar({ user, profile, activeTab, setActiveTab, onLogout }: NavbarProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'documents', label: 'Document Vault', icon: FileText },
    { id: 'career', label: 'Career Vault', icon: Briefcase },
    { id: 'profile', label: 'Profile', icon: UserCircle },
    { id: 'interview', label: 'Interview Prep', icon: Mic2 },
    ...(profile?.isAdmin ? [{ id: 'admin', label: 'Admin', icon: ShieldCheck }] : []),
  ];
  const navigate = (id: string) => {
    setActiveTab(id);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const name = user.displayName || profile?.displayName || 'Your account';

  return (
    <header className="no-print sticky top-0 z-40 border-b border-evergreen-900/60 brand-surface text-white shadow-[0_1px_0_rgb(255_255_255/0.04)]">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-6">
        <button onClick={() => navigate('overview')} aria-label="ProEase Career Advisor home" className="flex min-w-0 shrink-0 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass-300">
          <CareerAdvisorLogo className="h-9 w-9 sm:h-10 sm:w-10" />
          <span className="min-w-0 leading-none">
            <span className="block font-display text-lg font-semibold tracking-tight sm:text-xl">ProEase</span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-brass-200/90">Career Advisor</span>
          </span>
        </button>
        <nav aria-label="Main navigation" className="hidden items-center gap-0.5 xl:flex">
          {navItems.map(item => {
            const active = activeTab === item.id;
            return (
              <button key={item.id} onClick={() => navigate(item.id)} aria-current={active ? 'page' : undefined} className={cn('relative flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brass-300', active ? 'bg-white/10 text-white' : 'text-evergreen-100/70 hover:bg-white/5 hover:text-white')}>
                <item.icon className={cn('h-4 w-4', active ? 'text-brass-300' : '')} />{item.label}
                {active && <span aria-hidden="true" className="brass-rule absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full" />}
              </button>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('open_ai_chatbot'))} className="hidden h-9 gap-2 rounded-lg border-brass-300/40 bg-brass-300/10 text-xs font-semibold text-brass-100 shadow-none hover:bg-brass-300/20 hover:text-white sm:flex"><MessageSquare className="h-4 w-4" />Ask the advisor</Button>
          <Avatar className="h-9 w-9 ring-2 ring-brass-300/40" title={name}>
            <AvatarImage src={user.photoURL || ''} alt={name} />
            <AvatarFallback className="bg-evergreen-800 text-xs font-semibold text-brass-100">{name.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
          <Button variant="ghost" size="icon" onClick={onLogout} aria-label="Sign out" title="Sign out" className="hidden h-9 w-9 text-evergreen-100/70 hover:bg-white/10 hover:text-white xl:flex"><LogOut className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-10 w-10 text-white hover:bg-white/10 hover:text-white xl:hidden" aria-label={isMobileMenuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={isMobileMenuOpen} aria-controls="mobile-navigation" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>
      {isMobileMenuOpen && (
        <nav id="mobile-navigation" aria-label="Mobile navigation" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-white/10 px-3 pb-4 pt-2 xl:hidden">
          {navItems.map(item => {
            const active = activeTab === item.id;
            return (
              <button key={item.id} onClick={() => navigate(item.id)} aria-current={active ? 'page' : undefined} className={cn('flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium', active ? 'bg-white/10 text-white' : 'text-evergreen-100/80 hover:bg-white/5')}>
                <item.icon className={cn('h-4 w-4', active && 'text-brass-300')} />{item.label}
              </button>
            );
          })}
          <button onClick={() => { setIsMobileMenuOpen(false); window.dispatchEvent(new CustomEvent('open_ai_chatbot')); }} className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium text-brass-100 hover:bg-white/5 sm:hidden"><MessageSquare className="h-4 w-4" />Ask the advisor</button>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 px-4 pt-3"><span className="min-w-0 truncate text-sm text-evergreen-100/80">{name}</span><Button variant="ghost" onClick={onLogout} className="gap-2 text-brass-100 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" />Sign out</Button></div>
        </nav>
      )}
    </header>
  );
}
