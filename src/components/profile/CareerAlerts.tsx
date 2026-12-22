import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { 
  Bell, 
  Mail, 
  Search, 
  Loader2, 
  AlertCircle, 
  ExternalLink,
  Briefcase,
  CheckCircle2,
  Clock,
  RefreshCcw,
  ShieldCheck,
  Zap,
  Database,
  X,
  LogIn
} from 'lucide-react';
import { UserProfile } from '@/types';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { signInWithGoogle } from '@/lib/firebase';
import { classifyJobEmail } from '@/services/gemini';
import { buildGmailQuery, isBlockedSender } from '@/lib/jobEmailFilter';
import { Sparkles as SparklesIcon } from 'lucide-react';

interface JobUpdate {
  id: string;
  company: string;
  position: string;
  status: 'Interview' | 'Application Received' | 'Assessment' | 'Rejection' | 'Offer' | 'Withdrawn' | 'Closed' | 'Expired';
  date: string;
  timestamp: number;
  snippet: string;
}

export function CareerAlerts({ profile }: { profile: UserProfile }) {
  const [loading, setLoading] = useState(false);
  const [updates, setUpdates] = useState<JobUpdate[]>([]);
  const [error, setError] = useState<{ message: string; type?: string; link?: string | null } | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const handleConnect = async () => {
    setLoading(true);
    setError(null);
    try {
      const res: any = await signInWithGoogle();
      const token = res?.accessToken || res?.credential?.accessToken || sessionStorage.getItem('googleAccessToken');
      if (token) {
        sessionStorage.setItem('googleAccessToken', token);
        setNeedsAuth(false);
        setError(null);
        await fetchGmailUpdates(token);
      } else {
        setNeedsAuth(true);
        setError({ 
          message: "Please allow ProEase to access your Gmail so we can scan for career updates.",
          type: 'AUTH_EXPIRED'
        });
      }
    } catch (err: any) {
      console.error("Connection failed:", err);
      if (err?.code === 'auth/popup-closed-by-user') {
        setError({ 
          message: "Sign-in was cancelled before completion. Please reconnect your Gmail account.",
          type: 'AUTH_EXPIRED'
        });
      } else {
        setError({ 
          message: err?.message || "Connection failed. Please try again.",
          type: 'AUTH_EXPIRED'
        });
      }
      setNeedsAuth(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchGmailUpdates = async (explicitToken?: string) => {
    const token = explicitToken || sessionStorage.getItem('googleAccessToken');
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      // 1. Search for job-related emails from last 2 years 
      const scanPeriod = new Date();
      scanPeriod.setFullYear(scanPeriod.getFullYear() - 2);
      const afterDate = scanPeriod.toISOString().split('T')[0].replace(/-/g, '/');
      
      // Combined query with search filter if provided
      const query = buildGmailQuery(afterDate, searchQuery);
      
      const searchResponse = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=200`,
        {
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      if (!searchResponse.ok) {
        const errorBody = await searchResponse.json().catch(() => ({}));
        const apiErrorMessage = errorBody?.error?.message || "Unknown error";
        
        if (searchResponse.status === 401) {
          sessionStorage.removeItem('googleAccessToken');
          setNeedsAuth(true);
          setError({
            message: "Your Gmail session has expired. Please reconnect your account to continue syncing.",
            type: 'AUTH_EXPIRED'
          });
          return;
        }

        if (searchResponse.status === 403) {
          if (apiErrorMessage.toLowerCase().includes('not been used') || apiErrorMessage.toLowerCase().includes('disabled')) {
             // Extract any link from the error message
             const linkMatch = apiErrorMessage.match(/https?:\/\/[^\s]+/);
             const projectMatch = apiErrorMessage.match(/project (\d+)/i) || apiErrorMessage.match(/project[:\s]+([\w-]+)/i);
             const projectId = projectMatch ? projectMatch[1] : 'your project';
             
             const helpText = linkMatch 
               ? `Gmail API is disabled for project ${projectId}. Click the button below to enable it in the Google Cloud Console.`
               : `Gmail API is not enabled for project ${projectId}. Please enable it in the Google Cloud Console (APIs & Services).`;
             
             // Store the URL separately so we can render a proper button
             const targetUrl = linkMatch ? linkMatch[0].replace(/[.,;]$/, '') : null;
             
             setError({
               message: helpText,
               type: 'API_DISABLED',
               link: targetUrl
             });
             return;
          }
          sessionStorage.removeItem('googleAccessToken');
          setNeedsAuth(true);
          setError({
            message: "Gmail access denied. Please ensure you've granted the app permission to read your emails.",
            type: 'AUTH_EXPIRED'
          });
          return;
        }
        throw new Error(`Gmail API Error: ${apiErrorMessage} (Status: ${searchResponse.status})`);
      }

      const searchData = await searchResponse.json();
      if (!searchData.messages) {
        setUpdates([]);
        return;
      }

      // 2. Fetch details for each message
      const detailsPromises = searchData.messages.map(async (msg: any) => {
        const detailResponse = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}`,
          {
            headers: { Authorization: `Bearer ${token}` }
          }
        );
        if (detailResponse.status === 401) {
          sessionStorage.removeItem('googleAccessToken');
          setNeedsAuth(true);
          return null;
        }
        if (!detailResponse.ok) {
          console.warn(`Failed to fetch details for message ${msg.id}`);
          return null;
        }
        return detailResponse.json();
      });

      const messagesDetails = (await Promise.all(detailsPromises)).filter(m => m !== null);
      
      
      // Batch processing to avoid rate limits
      const BATCH_SIZE = 5;
      const classifiedResults: JobUpdate[] = [];
      
      for (let i = 0; i < messagesDetails.length; i += BATCH_SIZE) {
        const batch = messagesDetails.slice(i, i + BATCH_SIZE);
        const batchPromises = batch.map(async (msg: any) => {
          const headers = msg.payload.headers;
          const from = headers.find((h: any) => h.name === 'From')?.value || 'Unknown';
          
          if (isBlockedSender(from)) return null;

          const subject = headers.find((h: any) => h.name === 'Subject')?.value || 'No Subject';
          const timestamp = parseInt(msg.internalDate);
          
          const aiInfo = await classifyJobEmail(subject, msg.snippet, from);
          
          if (!aiInfo || aiInfo.status === 'Irrelevant') return null;

          return {
            id: msg.id,
            company: aiInfo.company || 'Unknown Company',
            position: aiInfo.position || subject.replace(/re:|fwd:/gi, '').trim(),
            status: aiInfo.status as JobUpdate['status'],
            date: new Date(timestamp).toLocaleDateString(),
            timestamp,
            snippet: msg.snippet
          };
        });
        
        const batchResults = await Promise.all(batchPromises);
        classifiedResults.push(...batchResults.filter((u): u is JobUpdate => u !== null));
      }

      const gmailUpdates = classifiedResults.sort((a, b) => b.timestamp - a.timestamp);
      setUpdates(gmailUpdates);
    } catch (err: any) {
      console.error("Gmail Sync Error:", err);
      setError({ message: err.message || "Failed to sync with Gmail." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGmailUpdates();
  }, []);

  const statuses: string[] = ['All', 'Interview', 'Application Received', 'Assessment', 'Offer', 'Rejection', 'Withdrawn', 'Closed', 'Expired'];
  const filteredUpdates = updates.filter(u => filterStatus === 'All' || u.status === filterStatus);

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Career alerts</h2>
          <p className="mt-1 text-sm text-slate-600">Interview, application and offer emails found in {profile.email}.</p>
        </div>
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              placeholder="Search emails"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchGmailUpdates()}
              className="pl-9"
            />
          </div>
          <Button onClick={() => fetchGmailUpdates()} disabled={loading} variant="outline" className="gap-2">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
            Refresh
          </Button>
        </div>
      </div>

      <Segmented
        label="Filter by status"
        value={filterStatus}
        onChange={setFilterStatus}
        items={statuses.map(status => ({ id: status, label: status, count: status === 'All' ? updates.length : updates.filter(u => u.status === status).length }))}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <div className="space-y-4 lg:col-span-1">
          <section className="pe-card space-y-4 p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-evergreen-50 text-evergreen-700"><Zap className="h-5 w-5" /></span>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Email sync</h3>
                <p className="text-sm text-slate-600">{needsAuth ? 'Not connected' : 'Connected'}</p>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-slate-600">Only emails about interviews, applications, assessments, offers and replies are shown. Newsletters, job-alert digests and receipts are left out.</p>
          </section>
          <section className="pe-card space-y-2 p-5">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900"><ShieldCheck className="h-4 w-4 text-primary" />Your privacy</h3>
            <p className="text-sm leading-relaxed text-slate-600">ProEase reads only the sender, subject and a short preview of each email to sort it. Email contents are not stored.</p>
          </section>
        </div>

        <div className="lg:col-span-3 space-y-4">
          {needsAuth ? (
            <div className="pe-card p-20 text-center">
              <div className="bg-indigo-50 p-6 rounded-3xl inline-block mb-4">
                <Mail className="h-10 w-10 text-indigo-400" />
              </div>
              <p className="text-slate-900 font-bold text-lg">Gmail connection required</p>
              <p className="text-slate-500 text-sm mt-1 mb-8">Access your career notifications directly in ProEase.</p>
              <Button 
                onClick={handleConnect}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                Connect Gmail account
              </Button>
            </div>
          ) : loading ? (
            <div className="h-64 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-100 shadow-sm transition-all">
              <Loader2 className="h-10 w-10 animate-spin text-primary mb-4" />
              <p className="text-slate-400 font-bold text-xs">Connecting to Gmail...</p>
            </div>
          ) : error ? (
            <div className="p-12 text-center bg-red-50 rounded-2xl border border-red-100 transition-all">
              <AlertCircle className="h-12 w-12 text-red-500 mx-auto mb-4" />
              <div className="space-y-4">
                <p className="text-red-900 font-bold text-lg">
                  {error.type === 'API_DISABLED' 
                    ? 'Gmail API Service Required' 
                    : error.type === 'AUTH_EXPIRED' 
                    ? 'Gmail Session Expired' 
                    : 'Gmail Sync Issue'}
                </p>
                <div className="text-red-700 text-sm font-medium max-w-md mx-auto leading-relaxed">
                  {error.message}
                </div>
                
                {error.type === 'API_DISABLED' && error.link && (
                  <div className="pt-4 space-y-3">
                    <Button 
                      onClick={() => window.open(error.link!, '_blank')}
                      className="rounded-2xl h-12 px-8 font-bold shadow-lg shadow-indigo-200 bg-indigo-600 hover:bg-indigo-700 text-white w-full sm:w-auto"
                    >
                      Enable Gmail API Now <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                    <p className="text-[10px] text-slate-400 font-bold mt-4">
                      Note: It may take 1-2 minutes for changes to propagate after enabling.
                    </p>
                  </div>
                )}
              </div>
              
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-8">
                {error.type === 'AUTH_EXPIRED' ? (
                  <Button 
                    onClick={handleConnect}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <LogIn className="mr-2 h-4 w-4" />
                    Reconnect Gmail Account
                  </Button>
                ) : (
                  <Button 
                    variant="outline" 
                    className="border-red-200 text-red-900 bg-white hover:bg-red-50 px-6 cursor-pointer" 
                    onClick={() => fetchGmailUpdates()}
                  >
                    <RefreshCcw className="mr-2 h-4 w-4" />
                    Try Again
                  </Button>
                )}
                
                <Button 
                  variant="ghost" 
                  className="text-red-600 px-6 hover:bg-red-100/50 cursor-pointer" 
                  onClick={() => setError(null)}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ) : filteredUpdates.length === 0 ? (
            <div className="pe-card p-20 text-center">
              <div className="bg-slate-50 p-6 rounded-3xl inline-block mb-4">
                <Mail className="h-10 w-10 text-slate-300" />
              </div>
              <p className="text-slate-500 font-bold text-lg">No {filterStatus !== 'All' ? filterStatus.toLowerCase() : ''} updates found.</p>
              <p className="text-slate-400 text-sm mt-1">Try scanning again or adjust your filters.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <AnimatePresence mode="popLayout">
                {filteredUpdates.map((update) => (
                  <motion.div
                    key={update.id}
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                  >
                    <Card className="pe-card group transition-all overflow-hidden">
                      <CardContent className="p-8 flex flex-col md:flex-row gap-6 items-start md:items-center">
                        <div className={cn(
                          "p-5 rounded-3xl border shadow-inner transition-transform group-hover:scale-105 duration-500 shrink-0",
                          update.status === 'Interview' ? 'bg-green-50 text-green-600 border-green-100' :
                          update.status === 'Offer' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                          update.status === 'Rejection' || update.status === 'Closed' || update.status === 'Expired' ? 'bg-red-50 text-red-600 border-red-100' :
                          update.status === 'Withdrawn' ? 'bg-slate-50 text-slate-600 border-slate-100' :
                          'bg-blue-50 text-blue-600 border-blue-100'
                        )}>
                          {update.status === 'Interview' ? <CheckCircle2 className="h-8 w-8" /> : 
                           update.status === 'Offer' ? <Briefcase className="h-8 w-8" /> : 
                           update.status === 'Rejection' || update.status === 'Closed' || update.status === 'Expired' ? <X className="h-8 w-8" /> : 
                           <Clock className="h-8 w-8" />}
                        </div>
                        <div className="flex-1 space-y-3">
                          <div className="flex flex-wrap items-center gap-4">
                            <h3 className="text-2xl font-bold text-slate-900 tracking-tight">{update.position}</h3>
                            <Badge className={cn(
                              "rounded-full font-bold uppercase text-[9px] tracking-widest px-3 py-1 border-none",
                              update.status === 'Interview' ? 'bg-green-500 text-white' :
                              update.status === 'Offer' ? 'bg-amber-500 text-white' :
                              update.status === 'Rejection' ? 'bg-slate-900 text-white' :
                              update.status === 'Withdrawn' ? 'bg-slate-400 text-white' :
                              update.status === 'Closed' ? 'bg-red-500 text-white' :
                              update.status === 'Expired' ? 'bg-slate-700 text-white' :
                              'bg-indigo-600 text-white'
                            )}>
                              {update.status}
                            </Badge>
                          </div>
                          <p className="text-lg text-primary font-bold flex items-center gap-2">
                             <Briefcase className="h-4 w-4" />
                             {update.company}
                          </p>
                          <p className="text-base text-slate-500 font-bold leading-relaxed line-clamp-2">
                            "{update.snippet}"
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-5 shrink-0">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-400 bg-slate-50 px-3 py-1 rounded-full">
                             <Clock className="h-3.5 w-3.5" />
                             {update.date}
                          </div>
                          <Button 
                            variant="default" 
                            size="lg" 
                            className="bg-slate-900 text-white hover:bg-primary transition-all"
                            onClick={() => window.open(`https://mail.google.com/mail/u/0/#inbox/${update.id}`, '_blank')}
                          >
                            Open email <ExternalLink className="ml-3 h-4 w-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
