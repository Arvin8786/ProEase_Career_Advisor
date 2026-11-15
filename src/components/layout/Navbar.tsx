import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LayoutDashboard, FileText, Briefcase, Mic2, LogOut, Menu, X, PenTool, ShieldCheck, UserCircle, MessageSquare } from 'lucide-react';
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
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
        <button onClick={() => navigate('overview')} aria-label="ProEase home" className="flex shrink-0 items-center gap-2.5 text-left">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-200"><PenTool className="h-5 w-5" /></span>
          <span className="text-xl font-bold tracking-tight text-slate-900">ProEase<span className="block text-[10px] font-medium tracking-wide text-slate-500">Your career workspace</span></span>
        </button>
        <nav aria-label="Main navigation" className="hidden items-center gap-1 xl:flex">
          {navItems.map(item => (
            <button key={item.id} onClick={() => navigate(item.id)} aria-current={activeTab === item.id ? 'page' : undefined} className={cn('flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors', activeTab === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900')}>
              <item.icon className="h-4 w-4" />{item.label}
            </button>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('open_ai_chatbot'))} className="hidden h-9 gap-2 rounded-lg border-indigo-100 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 sm:flex"><MessageSquare className="h-4 w-4" />AI Chat</Button>
          <Avatar className="h-9 w-9 ring-2 ring-white" title={name}>
            <AvatarImage src={user.photoURL || ''} alt={name} />
            <AvatarFallback className="bg-slate-100 text-xs font-semibold text-slate-700">{name.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
          <Button variant="ghost" size="icon" onClick={onLogout} aria-label="Sign out" className="hidden h-9 w-9 text-slate-400 hover:bg-red-50 hover:text-red-600 xl:flex"><LogOut className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 xl:hidden" aria-label={isMobileMenuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={isMobileMenuOpen} aria-controls="mobile-navigation" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>
      {isMobileMenuOpen && (
        <nav id="mobile-navigation" aria-label="Mobile navigation" className="border-t border-slate-100 bg-white p-3 xl:hidden">
          {navItems.map(item => (
            <button key={item.id} onClick={() => navigate(item.id)} aria-current={activeTab === item.id ? 'page' : undefined} className={cn('flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium', activeTab === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50')}><item.icon className="h-4 w-4" />{item.label}</button>
          ))}
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 px-4 pt-3"><span className="text-sm text-slate-600">{name}</span><Button variant="ghost" onClick={onLogout} aria-label="Sign out" className="gap-2 text-red-600"><LogOut className="h-4 w-4" />Sign out</Button></div>
        </nav>
      )}
    </header>
  );
}
