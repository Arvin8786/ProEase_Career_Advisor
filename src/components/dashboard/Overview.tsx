import React from 'react';
import { UserProfile } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { 
  FileText, 
  Briefcase, 
  TrendingUp, 
  CheckCircle2, 
  Clock,
  ArrowRight,
  Sparkles,
  AlertCircle,
  Loader2,
  Share2,
  Zap,
  Target,
  Rocket,
  ShieldCheck,
  GraduationCap,
  Users,
  UserCircle,
  PenTool,
  Receipt
} from 'lucide-react';
import { motion } from 'motion/react';
import { calculateReadinessScore } from '@/lib/profileUtils';
import { generateProfessionalSummary } from '@/services/gemini';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { updateLocalProfileField } from '@/lib/profileStorage';
import { PlanGuard } from '@/components/common/AccessGuard';
import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

interface OverviewProps {
  profile: UserProfile | null;
  setActiveTab: (tab: string) => void;
}

export function Overview({ profile, setActiveTab }: OverviewProps) {
  const [isRefining, setIsRefining] = React.useState(false);
  if (!profile) return null;

  const readinessScore = calculateReadinessScore(profile);
  const isOwner = profile.role === 'owner' || profile.email === 'arvin8786@gmail.com';

  const handleRefineSummary = async () => {
    setIsRefining(true);

    const logActivity = (type: any, action: any, detail: string) => {
      const activity = {
        id: Math.random().toString(36).substr(2, 9),
        type,
        action,
        detail,
        timestamp: new Date()
      };
      return [activity, ...(profile.activities || [])].slice(0, 50);
    };

    try {
      const summary = await generateProfessionalSummary(profile);
      await updateLocalProfileField(profile!.uid, {
        professionalSummary: summary,
        activities: logActivity('summary', 'updated', 'Refined professional summary with AI from Dashboard'),
        updatedAt: new Date()
      });
    } catch (error: any) {
      console.error("Refine Summary Error:", error);
      if (error?.code && typeof error.code === 'string' && error.code.startsWith('permission-')) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
      }
    } finally {
      setIsRefining(false);
    }
  };

  const handleShare = async () => {
    const formatProfile = (p: UserProfile) => {
      let text = `PROEASE PROFESSIONAL PROFILE: ${(p.displayName || "").toUpperCase()}\n`;
      text += `TITLE: ${p.professionalSummary?.split('.')[0] || 'Professional'}\n`;
      text += `------------------------------------------\n\n`;
      
      if (p.professionalSummary) {
        text += `EXECUTIVE SUMMARY:\n${p.professionalSummary}\n\n`;
      }

      if (p.experience && p.experience.length > 0) {
        text += `PROFESSIONAL EXPERIENCE:\n`;
        p.experience.forEach(exp => {
          text += `• ${exp.position} @ ${exp.company}\n`;
          text += `  Period: ${exp.startDate} - ${exp.isCurrent ? 'Present' : exp.endDate}\n`;
          if (exp.location) text += `  Location: ${exp.location}\n`;
          if (exp.description) text += `  Responsibilities:\n  ${exp.description.split('\n').join('\n  ')}\n`;
        });
        text += `\n`;
      }

      if (p.education && p.education.length > 0) {
        text += `EDUCATION:\n`;
        p.education.forEach(edu => {
          text += `• ${edu.degree} in ${edu.field}\n`;
          text += `  Institution: ${edu.school}\n`;
          text += `  Period: ${edu.startDate} - ${edu.isCurrent ? 'Present' : edu.endDate}\n`;
        });
        text += `\n`;
      }

      if (p.skills && p.skills.length > 0) {
        text += `CORE COMPETENCIES & SKILLS:\n`;
        text += `• ${p.skills.join('\n• ')}\n\n`;
      }

      if (p.projects && p.projects.length > 0) {
        text += `KEY PROJECTS:\n`;
        p.projects.forEach(proj => {
          text += `• ${proj.name}\n`;
          if (proj.description) text += `  ${proj.description}\n`;
          if (proj.link) text += `  Link: ${proj.link}\n`;
        });
        text += `\n`;
      }

      if (p.certifications && p.certifications.length > 0) {
        text += `CERTIFICATIONS:\n`;
        p.certifications.forEach(cert => {
          text += `• ${cert.name} (${cert.issuer}, ${cert.date})\n`;
        });
        text += `\n`;
      }

      if (p.languages && p.languages.length > 0) {
        text += `LANGUAGES:\n`;
        p.languages.forEach(lang => {
          text += `• ${lang.name} (${lang.proficiency})\n`;
        });
        text += `\n`;
      }

      if (p.references && p.references.length > 0) {
        text += `PROFESSIONAL REFERENCES:\n`;
        p.references.forEach(ref => {
          if (ref.isVisible !== false) {
            text += `• ${ref.name} - ${ref.position} @ ${ref.company}\n`;
            if (ref.email) text += `  Email: ${ref.email}\n`;
            if (ref.phone) text += `  Phone: ${ref.phone}\n`;
          }
        });
        text += `\n`;
      }

      if (p.email || p.phone || p.linkedin || p.website || p.address) {
        text += `CONTACT DETAILS:\n`;
        if (p.email) text += `Email: ${p.email}\n`;
        if (p.phone) text += `Phone: ${p.phone}\n`;
        if (p.linkedin) text += `LinkedIn: ${p.linkedin}\n`;
        if (p.website) text += `Website: ${p.website}\n`;
        if (p.address) text += `Address: ${p.address}\n`;
      }

      text += `\nShared via ProEase AI Career Strategist\n${window.location.origin}`;
      return text;
    };

    const shareContent = formatProfile(profile);

    if (navigator.share) {
      navigator.share({
        title: `${profile.displayName} - Professional Profile`,
        text: shareContent,
        url: window.location.href
      }).catch((error) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        console.error('Error sharing:', error);
      });
    } else {
      try {
        await navigator.clipboard.writeText(shareContent);
        alert('Full profile details copied to clipboard!');
      } catch {
        alert('Your browser could not copy the profile. Allow clipboard access and try again.');
      }
    }
  };

  const stats = [
    { label: 'Documents', value: 'Open your vault', icon: FileText, tab: 'documents', tone: 'bg-indigo-50 text-indigo-600' },
    { label: 'Experience', value: `${profile.experience?.length || 0} roles`, icon: Briefcase, tab: 'career', tone: 'bg-brass-50 text-brass-700' },
    { label: 'Profile completeness', value: `${readinessScore}%`, icon: Sparkles, tab: 'profile', tone: 'bg-violet-50 text-violet-600' },
    { label: 'Your plan', value: profile.plan === 'freeTrial' ? 'Free trial' : (profile.plan || 'Free'), icon: ShieldCheck, tab: 'career', tone: 'bg-emerald-50 text-emerald-600' },
  ];

  return (
    <div className="space-y-8 pb-12 overflow-x-clip">
      <section className="brand-surface relative overflow-hidden rounded-2xl p-6 text-white shadow-lift sm:p-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border border-brass-300/15" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-6 -top-10 h-44 w-44 rounded-full border border-brass-300/10" />
        <div className="relative flex flex-col justify-between gap-7 md:flex-row md:items-end">
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-200">Your career workspace</p>
            <h1 className="font-display text-3xl leading-tight text-white sm:text-[2.6rem]">Welcome back, <span className="italic text-brass-200">{(profile.displayName || 'there').split(' ')[0]}</span>.</h1>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-evergreen-100/75 sm:text-base">Pick up where you left off, or start the next document for your career move.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleShare} variant="outline" className="h-10 gap-2 rounded-lg border-white/20 bg-white/5 px-4 text-xs font-semibold text-white shadow-none hover:bg-white/10 hover:text-white"><Share2 className="h-4 w-4" />Share profile</Button>
            <Button onClick={() => setActiveTab('documents')} className="h-10 gap-2 rounded-lg bg-brass-300 px-4 text-xs font-semibold text-evergreen-950 hover:bg-brass-200"><FileText className="h-4 w-4" />Create document<ArrowRight className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
        {isOwner && <span className="relative mt-6 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-evergreen-50 ring-1 ring-white/15"><ShieldCheck className="h-3 w-3 text-brass-300" />Administrator workspace</span>}
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
        {stats.map((stat, i) => (
          <motion.button key={stat.label} type="button" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} onClick={() => setActiveTab(stat.tab)} className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-card transition-all hover:-translate-y-0.5 hover:border-evergreen-200 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-evergreen-500 sm:p-5">
            <div className="mb-4 flex items-center justify-between"><span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', stat.tone)}><stat.icon className="h-4 w-4" /></span><ArrowRight className="h-3.5 w-3.5 text-slate-300 transition-transform group-hover:translate-x-1" /></div>
            <p className="text-xs font-medium text-slate-500">{stat.label}</p>
            <p className="mt-1.5 text-lg font-semibold capitalize tracking-tight text-slate-900 sm:text-xl">{stat.value}</p>
          </motion.button>
        ))}
      </div>

      {profile.plan === 'freeTrial' && !isOwner && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-evergreen-700 via-evergreen-600 to-brass-400 p-1 border-none shadow-sm shadow-indigo-200/50"
        >
          <div className="bg-white/95 backdrop-blur-xl rounded-2xl p-8 md:p-14 relative overflow-hidden">
            {/* Decorative elements */}
            <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary/10 rounded-full blur-3xl animate-pulse" />
            <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl animate-pulse" />
            
            <div className="relative z-10 flex flex-col lg:flex-row items-center gap-12">
              <div className="flex-1 space-y-8 text-center lg:text-left">
                <div className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-600 shadow-sm">
                  <Zap className="h-4 w-4 fill-indigo-600" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.2em]">Premium Trial Active</span>
                </div>
                
                <div className="space-y-4">
                  <h2 className="font-display text-4xl md:text-6xl font-semibold tracking-tight text-slate-900 leading-[1.1]">
                    Master Your <span className="text-primary italic">Professional Destiny</span>
                  </h2>
                  <p className="text-xl text-slate-500 font-medium max-w-2xl leading-relaxed">
                    You're witnessing ProEase at its full potential. Every elite AI tool is at your command to accelerate your career growth.
                  </p>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4">
                  {[
                    { icon: Sparkles, text: "AI Resume Sculptor", sub: "Engineered for AI ATS systems", color: "text-amber-500", bg: "bg-amber-50" },
                    { icon: Target, text: "Strategic Goal Engine", sub: "Data-driven path to success", color: "text-blue-500", bg: "bg-blue-50" },
                    { icon: Briefcase, text: "Interview Elite Simulator", sub: "Real-time behavioral analysis", color: "text-purple-500", bg: "bg-purple-50" },
                    { icon: Rocket, text: "Unlimited AI Summaries", sub: "Dynamic narrative adaptation", color: "text-green-500", bg: "bg-green-50" },
                  ].map((item, idx) => (
                    <motion.div 
                      key={idx}
                      initial={{ opacity: 0, x: -20 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.1 * idx }}
                      className="flex items-center gap-4 p-5 rounded-3xl bg-slate-50/50 border border-slate-100 hover:bg-white hover:shadow-xl hover:shadow-slate-200/40 transition-all duration-300 group"
                    >
                      <div className={`${item.bg} p-3.5 rounded-2xl shadow-sm transition-transform group-hover:scale-110`}>
                        <item.icon className={`h-6 w-6 ${item.color}`} />
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900 text-sm">{item.text}</p>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wide mt-0.5">{item.sub}</p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
              
              <div className="lg:w-1/3 flex flex-col items-center justify-center space-y-8 bg-slate-50/80 backdrop-blur-sm p-10 rounded-2xl border border-white shadow-xl">
                <div className="relative">
                  <div className="w-40 h-40 rounded-full border-8 border-white flex flex-col items-center justify-center text-primary font-semibold shadow-sm bg-white relative overflow-hidden group">
                    <div className="absolute inset-0 bg-indigo-50/50 opacity-0 group-hover:opacity-100 transition-opacity" />
                    <span className="text-5xl tracking-tight relative z-10">
                      {profile.subscriptionExpiry ? Math.max(0, Math.ceil((new Date(profile.subscriptionExpiry?.toDate ? profile.subscriptionExpiry.toDate() : profile.subscriptionExpiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24))) : '∞'}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold relative z-10">Days Left</span>
                  </div>
                  <div className="absolute -bottom-4 -right-4 bg-primary text-white p-4 rounded-xl shadow-sm shadow-primary/40 animate-bounce">
                    <Rocket className="h-6 w-6" />
                  </div>
                </div>
                
                <div className="w-full space-y-4">
                  <Button 
                    onClick={() => setActiveTab('profile')}
                    className="w-full h-16 rounded-xl font-semibold uppercase tracking-wide text-xs shadow-sm shadow-primary/30 flex gap-3 group px-4"
                  >
                    <span>Supercharge Profile</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Button>
                  <p className="text-[10px] text-center text-slate-400 font-bold uppercase tracking-wide px-4">
                    Complete your profile to unlock full AI potential
                  </p>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-10">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="group relative"
          >
            <div className="absolute -inset-1 bg-gradient-to-tr from-evergreen-500/20 to-brass-300/25 rounded-2xl blur-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-1000" />
            <Card className="overflow-hidden h-full relative z-10 rounded-2xl shadow-none bg-white">
              <CardHeader className="border-b border-slate-100 p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-lg font-semibold text-slate-900">Your professional summary</CardTitle>
                    <CardDescription className="text-sm text-slate-500 mt-1">A clear introduction to what you bring.</CardDescription>
                  </div>
                  <div className="bg-indigo-50 p-2.5 rounded-xl">
                    <Sparkles className="h-5 w-5 text-primary" />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 sm:p-6 space-y-5">
                <div className="relative">
                  <p className="text-base leading-relaxed text-slate-600">
                    {profile.professionalSummary || "Your professional summary will appear here once you add experience to your Career Vault. Our AI will analyze your history to craft a compelling narrative."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <PlanGuard profile={profile} feature="aiAssistant">
                    <Button 
                      variant="default" 
                      className="rounded-xl h-10 px-4 font-semibold text-xs"
                      onClick={handleRefineSummary}
                      disabled={isRefining}
                    >
                      {isRefining ? <Loader2 className="mr-3 h-5 w-5 animate-spin" /> : <Sparkles className="mr-3 h-5 w-5" />}
                      Improve summary
                    </Button>
                  </PlanGuard>
                  <Button 
                    variant="outline" 
                    className="rounded-xl h-10 px-4 font-medium text-xs border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(profile.professionalSummary || "");
                        alert('Summary copied!');
                      } catch {
                        alert('Your browser could not copy the summary. Allow clipboard access and try again.');
                      }
                    }}
                  >
                    Copy summary
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>

        <motion.div
           initial={{ opacity: 0, x: 30 }}
           whileInView={{ opacity: 1, x: 0 }}
           viewport={{ once: true }}
        >
          <Card className="h-full flex flex-col rounded-2xl shadow-none bg-white overflow-hidden">
            <CardHeader className="border-b border-slate-100 p-5 sm:p-6">
              <CardTitle className="text-lg font-semibold text-slate-900">Recent activity</CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-y-auto max-h-[600px] custom-scrollbar">
              {(!profile.activities || profile.activities.length === 0) ? (
                <div className="p-8 text-center h-full flex flex-col items-center justify-center">
                  <div className="bg-slate-50 p-3 rounded-xl inline-block mb-4 border border-slate-100">
                    <CheckCircle2 className="h-7 w-7 text-slate-300" />
                  </div>
                  <p className="text-slate-600 font-medium text-sm">No activity yet</p>
                  <p className="text-slate-400 text-xs mt-1">Your recent actions will appear here.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-50">
                  {profile.activities.map((activity, i) => {
                    const date = activity.timestamp?.toDate ? activity.timestamp.toDate() : new Date(activity.timestamp);
                    const formattedDate = Number.isNaN(date.getTime()) ? 'Recently' : `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
                    
                    return (
                      <div key={activity.id || i} className="p-5 sm:p-6 hover:bg-slate-50/80 transition-colors group relative">
                        <div className="flex gap-4">
                          <div className="mt-0.5 h-fit bg-white p-2.5 rounded-xl shadow-sm border border-slate-100">
                            {activity.type === 'experience' && <Briefcase className="h-5 w-5 text-indigo-500" />}
                            {activity.type === 'education' && <GraduationCap className="h-5 w-5 text-blue-500" />}
                            {activity.type === 'reference' && <Users className="h-5 w-5 text-green-500" />}
                            {activity.type === 'summary' && <Sparkles className="h-5 w-5 text-amber-500" />}
                            {activity.type === 'personal' && <UserCircle className="h-5 w-5 text-slate-500" />}
                            {activity.type === 'signature' && <PenTool className="h-5 w-5 text-orange-500" />}
                            {activity.type === 'document' && <FileText className="h-5 w-5 text-emerald-600" />}
                            {activity.type === 'payment' && <Receipt className="h-5 w-5 text-green-600" />}
                            {activity.type !== 'experience' && activity.type !== 'education' && activity.type !== 'reference' && activity.type !== 'summary' && activity.type !== 'personal' && activity.type !== 'signature' && activity.type !== 'document' && activity.type !== 'payment' && (
                              <Clock className="h-5 w-5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0 space-y-1.5 pr-10">
                            <p className="text-[10px] font-semibold tracking-[0.16em] text-slate-400 uppercase">{formattedDate}</p>
                            <p className="font-semibold text-slate-800 tracking-tight leading-tight">{activity.detail}</p>
                            <p className="text-xs text-slate-400 font-bold uppercase tracking-wide">
                              {activity.action} {activity.type.replace('_', ' ')}
                            </p>
                          </div>
                        </div>
                        {activity.link && (
                          <div className="absolute top-1/2 -translate-y-1/2 right-4 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                            <a href={activity.link} aria-label={`Open ${activity.detail}`} onClick={(e) => {
                               if (activity.link?.startsWith('/#')) {
                                 e.preventDefault();
                                 setActiveTab(activity.link.replace('/#', ''));
                               }
                            }} className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white shadow-sm transition-colors hover:border-evergreen-200 hover:bg-evergreen-50 focus-visible:outline-2 focus-visible:outline-evergreen-500">
                              <ArrowRight className="h-4 w-4 text-primary" />
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>

    </div>
  );
}
