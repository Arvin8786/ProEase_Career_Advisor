import React, { useState, useEffect, useMemo } from 'react';
import { UserProfile, AdminConfig } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ProductCard } from '@/components/ui/product-card';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { 
  FileText, 
  Sparkles, 
  Download, 
  Eye, 
  Loader2,
  CheckCircle2,
  AlertCircle,
  PenTool,
  ArrowRight,
  Wand2,
  History,
  Layout,
  Trash2,
  Lock,
  Receipt,
  CreditCard,
  Clock,
  ShieldCheck,
  ExternalLink,
  Zap,
  Copy,
  Check,
  Search,
  Filter,
  UploadCloud,
  FolderLock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '@/lib/utils';
import { 
  generateResume, 
  generateTailoredResume,
  generateCoverLetter, 
  generateResignationLetter,
  professionalizeReason,
  generateResignationReason
} from '@/services/gemini';
import { calculateLastWorkingDay, workHistoryPrompt } from '@/lib/atsDocumentGenerator';
import { DocumentPreviewer } from './DocumentPreviewer';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { ProtectedDocumentViewer } from './ProtectedDocumentViewer';
import { UploadedDocumentsVault } from './UploadedDocumentsVault';
import { getGeneratedDocs, saveGeneratedDoc, findCachedDoc, deleteGeneratedDoc, updateGeneratedDoc, GeneratedDoc as DocHistory } from '@/lib/documentStorage';
import { logProfileActivity } from '@/lib/profileStorage';
import { cleanDocumentAsterisks, checkFeatureAccess, getMonthlyDocumentCount, FeatureAccessResult } from '@/lib/limits';
import { AppFeatureId } from '@/lib/constants';
import { db } from '@/lib/firebase';
import { doc, onSnapshot, collection, query, where, orderBy, updateDoc } from 'firebase/firestore';
import { createDocumentRequest, approveAndGenerateOfficialDoc } from '@/lib/documentRequests';
import { describeRequestStatus, getLabsPortalUrl, requestReference, LABS_NAME } from '@/lib/labs';
import { DocumentRequest } from '@/types';
import { useProfileLoadedEvent } from '@/lib/profileEvents';

interface DocumentGeneratorProps {
  profile: UserProfile | null;
}

type DocType = 'resume' | 'tailored_resume' | 'cover_letter' | 'resignation';

interface GeneratedDoc {
  type: DocType;
  date: string;
  id: string;
  content: string;
  position?: string;
}

export function DocumentGenerator({ profile }: DocumentGeneratorProps) {
  const [generating, setGenerating] = useState<DocType | null>(null);
  const [generatedDocs, setGeneratedDocs] = useState<GeneratedDoc[]>([]);
  
  // Real-time admin config and usage limits
  const [adminConfig, setAdminConfig] = useState<AdminConfig | null>(null);
  const labsUrl = getLabsPortalUrl(adminConfig);
  const [monthlyDocCount, setMonthlyDocCount] = useState<number>(0);
  const [featurePermissions, setFeaturePermissions] = useState<Record<string, FeatureAccessResult>>({});
  
  // Deletion modal state
  const [docToDelete, setDocToDelete] = useState<{ id: string; title: string } | null>(null);
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);

  // Modal States
  const [activeModal, setActiveModal] = useState<DocType | null>(null);
  const [previewDoc, setPreviewDoc] = useState<GeneratedDoc | null>(null);
  const [draftDoc, setDraftDoc] = useState<GeneratedDoc | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  
  // Resume Form
  const [resumeMode, setResumeMode] = useState<'current' | 'future'>('current');
  const [futureJobTitle, setFutureJobTitle] = useState('');
  
  // Tailored Resume Form
  const [tailoredJobTitle, setTailoredJobTitle] = useState('');
  const [tailoredCompany, setTailoredCompany] = useState('');
  const [tailoredJobDesc, setTailoredJobDesc] = useState('');

  // Cover Letter Form
  const [clCompany, setClCompany] = useState('');
  const [clJobTitle, setClJobTitle] = useState('');
  
  // Document Date & Resignation Form
  const [docDate, setDocDate] = useState<string>(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [resignCompany, setResignCompany] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('30 days');
  const [resignReason, setResignReason] = useState('');
  const [isProfessionalizing, setIsProfessionalizing] = useState(false);
  const [isGeneratingReason, setIsGeneratingReason] = useState(false);

  const calculatedResignDates = useMemo(() => {
    return calculateLastWorkingDay(docDate, noticePeriod);
  }, [docDate, noticePeriod]);

  // Document request and locked preview states
  const [userRequests, setUserRequests] = useState<DocumentRequest[]>([]);
  const historyPrompt = workHistoryPrompt(profile);
  const pendingRequestCount = userRequests.filter(r => r.status === 'pending_approval').length;
  const [selectedRequest, setSelectedRequest] = useState<DocumentRequest | null>(null);
  const [isLockedViewerOpen, setIsLockedViewerOpen] = useState(false);
  const [activeDocTab, setActiveDocTab] = useState<'templates' | 'generated' | 'uploads' | 'orders'>('templates');
  const [uploadedDocsCount, setUploadedDocsCount] = useState<number>(0);
  
  // Document Generated List Filter & Search State
  const [docSearchQuery, setDocSearchQuery] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState<string>('all');
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [customResignCompany, setCustomResignCompany] = useState('');

  useProfileLoadedEvent((detail) => {
    if (!detail.targetFieldIds.includes('experience')) return;
    const experiences = detail.fields.experience || [];
    if (experiences.length > 0) {
      const currentRole = experiences.find((exp) => exp.isCurrent) || experiences[0];
      if (currentRole?.company) {
        setResignCompany((prev) => prev || currentRole.company);
      }
    }
  });

  // Real-time listener for user's document requests
  useEffect(() => {
    if (!profile?.uid) return;
    const q = query(
      collection(db, 'document_requests'),
      where('userId', '==', profile.uid)
    );
    const unsub = onSnapshot(q, (snapshot) => {
      const list: DocumentRequest[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          ...data,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(data.createdAt || Date.now()),
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(data.updatedAt || Date.now()),
          approvedAt: data.approvedAt?.toDate ? data.approvedAt.toDate() : (data.approvedAt ? new Date(data.approvedAt) : undefined)
        } as DocumentRequest);
      });
      // Sort client-side by date descending
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setUserRequests(list);

      // Keep selectedRequest updated in real-time if it's currently open
      setSelectedRequest((prev) => {
        if (!prev) return null;
        const updated = list.find((r) => r.id === prev.id);
        return updated || prev;
      });
    }, (err) => {
      console.warn("Could not listen to document requests:", err);
    });

    return () => unsub();
  }, [profile?.uid]);

  // Listen to Admin Configuration
  useEffect(() => {
    if (!profile?.uid) {
      setAdminConfig(null);
      return;
    }
    const unsub = onSnapshot(doc(db, 'admin_config', 'global'), (snap) => {
      if (snap.exists()) {
        setAdminConfig(snap.data() as AdminConfig);
      }
    }, (err) => {
      console.warn("Could not listen to admin config:", err);
    });
    return () => unsub();
  }, [profile?.uid]);

  // Update monthly document usage
  const refreshDocCount = async () => {
    if (profile?.uid) {
      const count = await getMonthlyDocumentCount(profile.uid);
      setMonthlyDocCount(count);
    }
  };

  useEffect(() => {
    refreshDocCount();
  }, [profile?.uid]);

  // Reactive evaluation of feature permissions
  useEffect(() => {
    if (!profile) return;
    let isCurrent = true;

    const checkAll = async () => {
      const [resResume, resCL, resResign] = await Promise.all([
        checkFeatureAccess('resumeGeneration', profile, adminConfig, monthlyDocCount),
        checkFeatureAccess('coverLetterGeneration', profile, adminConfig, monthlyDocCount),
        checkFeatureAccess('resignationGeneration', profile, adminConfig, monthlyDocCount),
      ]);

      if (isCurrent) {
        setFeaturePermissions({
          resume: resResume,
          tailored_resume: resResume,
          cover_letter: resCL,
          resignation: resResign
        });
      }
    };

    checkAll();
    return () => { isCurrent = false; };
  }, [profile, adminConfig, monthlyDocCount]);

  useEffect(() => {
    const handleAiTrigger = (e: any) => {
      const type = e.detail?.type;
      if (type) {
        if (type === 'resume') setActiveModal('resume');
        else if (type === 'cover_letter') setActiveModal('cover_letter');
        else if (type === 'resignation_letter') setActiveModal('resignation');
      }
    };
    window.addEventListener('ai_generate_doc', handleAiTrigger);
    return () => window.removeEventListener('ai_generate_doc', handleAiTrigger);
  }, []);

  useEffect(() => {
    if (profile?.uid) {
      loadHistory();
    }
  }, [profile?.uid]);

  const loadHistory = async () => {
    if (!profile?.uid) return;
    try {
      const history = await getGeneratedDocs(profile.uid);
      setGeneratedDocs(history.map(h => ({
        id: h.id,
        type: h.type as DocType,
        content: h.content,
        date: h.createdAt instanceof Date ? h.createdAt.toLocaleDateString() : new Date(h.createdAt).toLocaleDateString(),
        position: h.title
      })));
    } catch (err) {
      console.warn("Failed to load generated docs history:", err);
    }
  };

  // Comprehensive list of all generated documents (combining saved collection + user requests with content)
  const allGeneratedDocs = useMemo(() => {
    const map = new Map<string, GeneratedDoc>();
    
    // 1. Add saved documents from Firestore generated_documents
    generatedDocs.forEach(d => map.set(d.id, d));
    
    // 2. Add approved/draft documents from userRequests if not already included
    userRequests.forEach(req => {
      const content = req.finalContent || req.draftContent;
      if (content && !map.has(req.id)) {
        map.set(req.id, {
          id: req.id,
          type: req.docType,
          date: req.createdAt instanceof Date ? req.createdAt.toLocaleDateString() : new Date(req.createdAt).toLocaleDateString(),
          content: cleanDocumentAsterisks(content),
          position: req.title
        });
      }
    });

    return Array.from(map.values());
  }, [generatedDocs, userRequests]);

  // Filtered generated documents list based on search and type filter
  const filteredGeneratedDocs = useMemo(() => {
    return allGeneratedDocs.filter(doc => {
      const matchesType = docTypeFilter === 'all' || doc.type === docTypeFilter;
      const matchesQuery = !docSearchQuery.trim() || 
        (doc.position || '').toLowerCase().includes(docSearchQuery.toLowerCase()) ||
        doc.type.toLowerCase().includes(docSearchQuery.toLowerCase()) ||
        doc.content.toLowerCase().includes(docSearchQuery.toLowerCase());
      return matchesType && matchesQuery;
    });
  }, [allGeneratedDocs, docTypeFilter, docSearchQuery]);

  const handleCopyDocText = async (doc: GeneratedDoc) => {
    try {
      await navigator.clipboard.writeText(cleanDocumentAsterisks(doc.content));
      setCopiedDocId(doc.id);
      setTimeout(() => setCopiedDocId(null), 2000);
    } catch (err) {
      console.error("Copy failed:", err);
    }
  };

  if (!profile) return null;

  const confirmDeleteDoc = async () => {
    if (!docToDelete || !profile?.uid) return;
    setIsDeletingDoc(true);
    const id = docToDelete.id;
    try {
      if (!id.startsWith('draft-')) {
        await deleteGeneratedDoc(profile.uid, id);
      }
      setGeneratedDocs(prev => prev.filter(d => d.id !== id));
      setDocToDelete(null);
      await refreshDocCount();
    } catch (error) {
      console.error("Delete failed:", error);
      setGeneratedDocs(prev => prev.filter(d => d.id !== id));
      setDocToDelete(null);
    } finally {
      setIsDeletingDoc(false);
    }
  };

  const handleOpenPreview = (doc: GeneratedDoc) => {
    setPreviewDoc(doc);
    setDraftDoc(null);
    setIsPreviewOpen(true);
  };

  const handleSaveDraft = async (updatedContent: string) => {
    if (!profile?.uid) return;
    
    try {
      const cleaned = cleanDocumentAsterisks(updatedContent);
      if (draftDoc) {
        const docId = await saveGeneratedDoc(profile.uid, {
          type: draftDoc.type as any,
          title: draftDoc.position || 'Generated Document',
          content: cleaned,
          params: {} 
        });

        const savedDoc: GeneratedDoc = {
          ...draftDoc,
          id: docId || Math.random().toString(36).substr(2, 9),
          content: cleaned
        };

        setGeneratedDocs(prev => [savedDoc, ...prev]);
        await refreshDocCount();
        
        // Log activity in Career Stream
        await logProfileActivity(
          profile.uid,
          'document',
          'generated',
          `Generated a new ${draftDoc.type.replace('_', ' ')} for ${draftDoc.position}`,
          '/#documents'
        );

        setDraftDoc(null);
        setPreviewDoc(null);
        setIsPreviewOpen(false);
      } else if (previewDoc) {
        // Handle update of existing document
        await updateGeneratedDoc(profile.uid, previewDoc.id, { content: cleaned });
        
        // Also persist update to Firestore document_requests collection if it's an approved request
        try {
          const reqRef = doc(db, 'document_requests', previewDoc.id);
          await updateDoc(reqRef, {
            finalContent: cleaned,
            updatedAt: new Date()
          });
        } catch (_) {}

        setGeneratedDocs(prev => prev.map(d => 
          d.id === previewDoc.id ? { ...d, content: cleaned } : d
        ));
        
        // Update local preview state instead of closing
        setPreviewDoc({ ...previewDoc, content: cleaned });
      }
    } catch (error) {
      console.error("Save/Update failed:", error);
    }
  };

  const handleGenerateReason = async () => {
    setIsGeneratingReason(true);
    try {
      const result = await generateResignationReason(); 
      setResignReason(result || '');
    } catch (error) {
      console.error("Generate reason failed:", error);
    } finally {
      setIsGeneratingReason(false);
    }
  };

  const handleGenerate = async (type: DocType) => {
    // 1. Enforce Admin Limits and Expiry before generating!
    const featureMap: Record<DocType, AppFeatureId> = {
      resume: 'resumeGeneration',
      tailored_resume: 'resumeGeneration',
      cover_letter: 'coverLetterGeneration',
      resignation: 'resignationGeneration'
    };
    const access = await checkFeatureAccess(featureMap[type], profile, adminConfig, monthlyDocCount);
    if (!access.allowed) {
      alert(`Limit or Access Restriction:\n${access.message}`);
      return;
    }

    setActiveModal(null);
    
    // Capture position title & effective resignation company
    const effectiveResignCompany = resignCompany === '__custom__' ? customResignCompany.trim() : (resignCompany.trim() || customResignCompany.trim());
    
    const position = type === 'resume' ? (resumeMode === 'future' && futureJobTitle.trim() ? futureJobTitle.trim() : 'Professional Resume') :
                     type === 'tailored_resume' ? (tailoredJobTitle.trim() ? `Tailored Resume - ${tailoredJobTitle.trim()}${tailoredCompany.trim() ? ` (${tailoredCompany.trim()})` : ''}` : 'Tailored Resume') :
                     type === 'cover_letter' ? (clJobTitle.trim() ? `Cover Letter - ${clJobTitle.trim()}${clCompany.trim() ? ` at ${clCompany.trim()}` : ''}` : 'Cover Letter') : 
                     type === 'resignation' ? `Resignation from ${effectiveResignCompany || 'Company'}` : 'Document';

    // Create a signature based on current parameters and profile state
    const params = {
      resumeMode,
      documentDate: docDate,
      futureJobTitle: type === 'resume' ? futureJobTitle : '',
      tailoredJobTitle: type === 'tailored_resume' ? tailoredJobTitle : '',
      tailoredCompany: type === 'tailored_resume' ? tailoredCompany : '',
      tailoredJobDesc: type === 'tailored_resume' ? tailoredJobDesc : '',
      clCompany: type === 'cover_letter' ? clCompany : '',
      clJobTitle: type === 'cover_letter' ? clJobTitle : '',
      resignCompany: type === 'resignation' ? effectiveResignCompany : '',
      noticePeriod: type === 'resignation' ? noticePeriod : '',
      resignReason: type === 'resignation' ? resignReason : '',
      profileHash: JSON.stringify(profile)
    };
    
    setGenerating(type);
    
    try {
      // Check cache first
      const cached = await findCachedDoc(profile.uid, type, params);
      if (cached) {
        const cachedDoc: GeneratedDoc = {
          type,
          date: cached.createdAt instanceof Date ? cached.createdAt.toLocaleDateString() : new Date(cached.createdAt).toLocaleDateString(),
          id: cached.id,
          content: cleanDocumentAsterisks(cached.content),
          position: cached.title
        };
        // Move to top if already exists or just show
        setGeneratedDocs(prev => [cachedDoc, ...prev.filter(d => d.id !== cached.id)]);
        handleOpenPreview(cachedDoc);
        setGenerating(null);
        return;
      }

      let content = '';
      try {
        if (type === 'resume') {
          content = await generateResume(profile, resumeMode === 'future' ? futureJobTitle : undefined);
        } else if (type === 'tailored_resume') {
          const targetTitle = tailoredJobTitle.trim() || profile?.experience?.[0]?.position || 'Target Position';
          content = await generateTailoredResume(profile, targetTitle, tailoredCompany.trim(), tailoredJobDesc.trim());
        } else if (type === 'cover_letter') {
          const targetCompany = clCompany.trim() || 'Target Company';
          const targetRole = clJobTitle.trim() || profile?.experience?.[0]?.position || 'Target Position';
          content = await generateCoverLetter(profile, targetCompany, targetRole, docDate);
        } else if (type === 'resignation') {
          if (!effectiveResignCompany) {
            alert("Please provide or enter the Company Name for the Resignation Letter.");
            setGenerating(null);
            return;
          }
          content = await generateResignationLetter(profile, effectiveResignCompany, noticePeriod, resignReason, docDate);
        }
      } catch (aiErr: any) {
        console.error("AI Service Error:", aiErr);
        throw new Error(aiErr.message || "The AI was unable to generate content at this time. Please try again.");
      }

      if (!content) throw new Error("AI returned empty content. Please try again.");

      // Clean asterisks immediately upon generation
      const cleanedContent = cleanDocumentAsterisks(content);

      // Save the draft as a document request for review
      const newRequest = await createDocumentRequest({
        userId: profile.uid,
        userEmail: profile.email,
        userName: profile.displayName || profile.email.split('@')[0],
        docType: type,
        title: position,
        draftContent: cleanedContent,
        params
      });

      // Immediately add to generatedDocs state so it is instantly in the Generated Documents list!
      const immediateDoc: GeneratedDoc = {
        id: newRequest.id,
        type,
        date: docDate ? new Date(docDate.includes('T') ? docDate : `${docDate}T00:00:00`).toLocaleDateString() : new Date().toLocaleDateString(),
        content: cleanedContent,
        position
      };
      setGeneratedDocs(prev => [immediateDoc, ...prev.filter(d => d.id !== newRequest.id)]);

      // Automatically open in Protected / Locked Document Viewer
      setSelectedRequest(newRequest);
      setIsLockedViewerOpen(true);
      
      // Log immediate generation in Career Stream
      await logProfileActivity(
        profile.uid,
        'document',
        'generated',
        `Generated draft ${type.replace('_', ' ')} for ${position} (ref ${newRequest.transactionId})`,
        '/#documents'
      );
      
      await refreshDocCount();
    } catch (error: any) {
      console.error("Generation failed:", error);
      alert(`Generation Failed: ${error.message || "Unknown AI error"}. Please check your connection or try a different role name.`);
    } finally {
      setGenerating(null);
    }
  };

  const handleAdminApproveRequest = async (req: DocumentRequest) => {
    try {
      const result = await approveAndGenerateOfficialDoc(req, profile.email, null);
      if (!result.success) throw new Error(result.error || 'Approval failed');
      setIsLockedViewerOpen(false);
      handleOpenApprovedDoc({
        ...req,
        status: 'approved'
      });
    } catch (err: any) {
      console.error("Admin approval error:", err);
      alert("Could not approve this request: " + (err.message || "Unknown error"));
    }
  };

  const handleOpenApprovedDoc = (req: DocumentRequest) => {
    const finalContent = req.finalContent || req.draftContent;
    const docObj: GeneratedDoc = {
      id: req.id,
      type: req.docType,
      date: req.approvedAt ? new Date(req.approvedAt).toLocaleDateString() : new Date(req.createdAt).toLocaleDateString(),
      content: finalContent,
      position: req.title
    };
    setPreviewDoc(docObj);
    setIsPreviewOpen(true);
  };

  const handleOpenLockedDraft = (req: DocumentRequest) => {
    setSelectedRequest(req);
    setIsLockedViewerOpen(true);
  };

  const handleProfessionalize = async () => {
    if (!resignReason.trim()) return;
    setIsProfessionalizing(true);
    try {
      const betterReason = await professionalizeReason(resignReason);
      setResignReason(betterReason || resignReason);
    } catch (error) {
      console.error("Professionalize failed:", error);
    } finally {
      setIsProfessionalizing(false);
    }
  };

  const isAdmin = Boolean(profile.isAdmin || profile.role === 'admin' || profile.role === 'owner');

  const docTemplates = [
    { 
      id: 'resume', 
      title: 'Professional Resume', 
      description: 'A modern, ATS-friendly resume optimized for your industry.',
      icon: FileText,
      color: 'bg-blue-50 text-blue-600'
    },
    { 
      id: 'tailored_resume', 
      title: 'Tailored Resume', 
      description: 'Custom ATS resume matched precisely to your target job & company.',
      icon: Wand2,
      color: 'bg-emerald-50 text-emerald-600'
    },
    { 
      id: 'cover_letter', 
      title: 'Cover Letter', 
      description: 'A persuasive letter tailored to a specific job description.',
      icon: Sparkles,
      color: 'bg-purple-50 text-purple-600'
    },
    { 
      id: 'resignation', 
      title: 'Resignation Letter', 
      description: 'A professional and polite resignation letter for your current role.',
      icon: PenTool,
      color: 'bg-orange-50 text-orange-600'
    }
  ];

  return (
    <div className="space-y-10">
      {/* How official documents work */}
      <section className="pe-card flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h2 className="text-base font-semibold text-slate-900">How documents work</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">Create a draft from your profile and preview it straight away. Once it is approved you can view, edit and download the PDF. Quotes and payments are handled by {LABS_NAME}.</p>
        </div>
        <ol className="flex flex-wrap gap-3 text-sm text-slate-700">
          {['Create a draft', 'Approval and any quote', 'View, edit and download'].map((label, i) => (
            <li key={label} className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-evergreen-50 text-xs font-semibold text-evergreen-700">{i + 1}</span>{label}</li>
          ))}
          {labsUrl && <li><a href={labsUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">Contact {LABS_NAME}</a></li>}
        </ol>
      </section>

      {/* Sections */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Segmented label="Document sections" value={activeDocTab as string} onChange={(id) => setActiveDocTab(id as typeof activeDocTab)}
          items={[
            { id: 'templates', label: 'Templates', icon: Layout },
            { id: 'generated', label: 'Generated', icon: FileText, count: allGeneratedDocs.length },
            { id: 'uploads', label: 'Uploaded', icon: UploadCloud, count: uploadedDocsCount },
            { id: 'orders', label: 'Requests', icon: Receipt, count: userRequests.length },
          ]} />
        {pendingRequestCount > 0 && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <Clock className="h-4 w-4 shrink-0" />
            {pendingRequestCount === 1 ? '1 draft is' : `${pendingRequestCount} drafts are`} waiting for review.
          </p>
        )}
      </div>

      {activeDocTab === 'templates' ? (
        <div className="space-y-8">
          <section className="pe-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-evergreen-50 text-evergreen-700"><UploadCloud className="h-5 w-5" /></span>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Have an offer letter, payslip or contract to keep?</h3>
                <p className="mt-0.5 text-sm text-slate-600">Upload it to your private vault, then download it or share it to WhatsApp or email.</p>
              </div>
            </div>
            <Button className="h-10 shrink-0 gap-2 px-4" onClick={() => setActiveDocTab('uploads')}><UploadCloud className="h-4 w-4" />Open uploaded documents</Button>
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {docTemplates.map((template) => {
              const perm = featurePermissions[template.id];
              const isAllowed = perm ? perm.allowed : true;
              const lockReason = perm?.message;
              const notes = template.id === 'resume' ? [
                (profile.skills?.length || 0) === 0 && 'Skills will be left out because your profile has none.',
                (profile.references?.length || 0) === 0 && 'References will be left out because your profile has none.',
                (profile.languages?.length || 0) === 0 && 'Languages will be left out because your profile has none.',
              ].filter(Boolean) as string[] : [];
              return (
                <ProductCard
                  key={template.id}
                  title={template.title}
                  description={template.description}
                  icon={template.icon}
                  tone={isAllowed ? 'evergreen' : 'neutral'}
                  badge={!isAllowed ? <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" />Locked</span> : undefined}
                  meta={(!isAllowed && lockReason) ? <span className="text-red-600">{lockReason}</span> : notes.length ? <ul className="space-y-1">{notes.map(n => <li key={n} className="flex items-start gap-1.5 text-amber-700"><AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />{n}</li>)}</ul> : undefined}
                  actions={(
                    <Button
                      className="h-10 w-full gap-2"
                      disabled={generating !== null || !isAllowed}
                      onClick={() => {
                        if (!isAllowed) { alert(`This feature is locked.\n${lockReason || 'It is not available on your current plan or limit.'}`); return; }
                        setActiveModal(template.id as DocType);
                      }}
                    >
                      {generating === template.id ? <Loader2 className="h-4 w-4 animate-spin" /> : !isAllowed ? <Lock className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                      {!isAllowed ? 'Locked' : 'Create draft'}
                    </Button>
                  )}
                />
              );
            })}
          </div>
        </div>
      ) : activeDocTab === 'generated' ? (
        /* Full Generated Documents Library View */
        <div className="space-y-6">
          <Card className="pe-card overflow-hidden">
            <CardHeader className="p-5 sm:p-6 border-b border-slate-100">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <div className="bg-primary/10 p-2.5 rounded-xl text-primary">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-semibold tracking-tight text-slate-900">
                        Generated documents library
                      </CardTitle>
                      <CardDescription className="mt-0.5">
                        Access, view, edit, copy, and download PDFs of all your generated career documents.
                      </CardDescription>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Button 
                    className="bg-primary hover:bg-primary/90 text-white"
                    onClick={() => setActiveDocTab('templates')}
                  >
                    + Create New Document
                  </Button>
                </div>
              </div>

              {/* Search & Filter Controls */}
              <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-200/60">
                {/* Search Bar */}
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input 
                    placeholder="Search documents by title, role or keywords..." 
                    value={docSearchQuery}
                    onChange={(e) => setDocSearchQuery(e.target.value)}
                    className="pl-10 h-10 rounded-xl bg-white border-slate-200 text-sm"
                  />
                  {docSearchQuery && (
                    <button 
                      onClick={() => setDocSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-bold"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  {[
                    { id: 'all', label: 'All', count: allGeneratedDocs.length },
                    { id: 'resume', label: 'Resumes', count: allGeneratedDocs.filter(d => d.type === 'resume').length },
                    { id: 'tailored_resume', label: 'Tailored', count: allGeneratedDocs.filter(d => d.type === 'tailored_resume').length },
                    { id: 'cover_letter', label: 'Cover Letters', count: allGeneratedDocs.filter(d => d.type === 'cover_letter').length },
                    { id: 'resignation', label: 'Resignation', count: allGeneratedDocs.filter(d => d.type === 'resignation').length },
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      onClick={() => setDocTypeFilter(filter.id)}
                      className={cn(
                        "px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5",
                        docTypeFilter === filter.id
                          ? "bg-slate-900 text-white shadow-sm"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      )}
                    >
                      <span>{filter.label}</span>
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.2 rounded-full",
                        docTypeFilter === filter.id ? "bg-white/20 text-white" : "bg-slate-200 text-slate-600"
                      )}>
                        {filter.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-6 md:p-8">
              {filteredGeneratedDocs.length === 0 ? (
                <div className="p-16 text-center space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                    <FileText className="h-8 w-8" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-800">
                    {allGeneratedDocs.length === 0 ? "No documents generated yet" : "No matching documents found"}
                  </h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    {allGeneratedDocs.length === 0 
                      ? "Create your first professional ATS-ready resume, tailored application, cover letter, or resignation letter now."
                      : `Try adjusting your search query "${docSearchQuery}" or category filter.`}
                  </p>
                  <Button 
                    className="bg-primary hover:bg-primary/90 text-white mt-2"
                    onClick={() => {
                      setDocSearchQuery('');
                      setDocTypeFilter('all');
                      if (allGeneratedDocs.length === 0) setActiveDocTab('templates');
                    }}
                  >
                    {allGeneratedDocs.length === 0 ? "Create Document Now" : "Reset Filters"}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredGeneratedDocs.map((doc) => {
                    const typeLabel = doc.type === 'tailored_resume' ? 'Tailored Resume' :
                                      doc.type === 'cover_letter' ? 'Cover Letter' :
                                      doc.type === 'resignation' ? 'Resignation Letter' : 'Standard Resume';
                    const badgeBg = doc.type === 'resume' ? 'bg-slate-900 text-primary' :
                                    doc.type === 'tailored_resume' ? 'bg-emerald-600 text-white' :
                                    doc.type === 'cover_letter' ? 'bg-indigo-600 text-white' :
                                    'bg-amber-600 text-white';

                    // Extract preview lines (strip markdown hashes and asterisks)
                    const previewSnippet = cleanDocumentAsterisks(doc.content)
                      .split('\n')
                      .filter(line => line.trim().length > 0 && !line.trim().startsWith('#'))
                      .slice(0, 3)
                      .join(' • ');

                    return (
                      <Card 
                        key={doc.id} 
                        className="pe-card hover:border-primary/40 transition-all flex flex-col justify-between overflow-hidden group"
                      >
                        <div className="p-6 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn("text-[10px] font-semibold  px-2.5 py-1 rounded-full", badgeBg)}>
                              {typeLabel}
                            </span>
                            <span className="text-xs text-slate-400 font-medium">
                              {doc.date}
                            </span>
                          </div>

                          <div>
                            <h4 className="text-lg font-bold text-slate-900 line-clamp-1 group-hover:text-primary transition-colors">
                              {doc.position || typeLabel}
                            </h4>
                            <p className="text-xs text-slate-500 mt-2 line-clamp-3 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100 font-mono">
                              {previewSnippet || "Ready for download and editing."}
                            </p>
                          </div>
                        </div>

                        <div className="p-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-1">
                            <Button 
                              size="sm"
                              className="bg-primary hover:bg-primary/90 text-white text-xs h-9 px-3 flex-1"
                              onClick={() => handleOpenPreview(doc)}
                            >
                              <Eye className="h-3.5 w-3.5 mr-1.5" /> View & Edit
                            </Button>
                            
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-slate-200 text-slate-700 hover:bg-white text-xs h-9 px-2.5"
                              onClick={() => handleOpenPreview(doc)}
                              title="Download PDF"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>

                            <Button
                              size="sm"
                              variant="outline"
                              className={cn(
                                "rounded-xl font-bold border-slate-200 text-xs h-9 px-2.5 transition-all",
                                copiedDocId === doc.id ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "text-slate-700 hover:bg-white"
                              )}
                              onClick={() => handleCopyDocText(doc)}
                              title="Copy Document Text"
                            >
                              {copiedDocId === doc.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            </Button>
                          </div>

                          <Button
                            size="icon"
                            variant="ghost"
                            className="rounded-xl h-9 w-9 text-slate-400 hover:text-red-600 hover:bg-red-50"
                            onClick={() => setDocToDelete({ id: doc.id, title: doc.position || typeLabel })}
                            title="Delete Document"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : activeDocTab === 'uploads' ? (
        <UploadedDocumentsVault 
          profile={profile} 
          onDocCountChange={setUploadedDocsCount} 
        />
      ) : (
        /* Orders and Requests List View */
        <Card className="pe-card overflow-hidden">
          <CardHeader className="p-5 sm:p-6 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-semibold tracking-tight text-slate-900">
                  Your document requests
                </CardTitle>
                <CardDescription className="mt-1">
                  Follow each draft from review to approval, and download approved documents. Quote your reference to {LABS_NAME} for any quote or payment.
                </CardDescription>
              </div>
              <Button 
                variant="outline" 
                size="sm" 
                className=""
                onClick={() => setActiveDocTab('templates')}
              >
                + New Document
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {userRequests.length === 0 ? (
              <div className="p-16 text-center space-y-4">
                <Receipt className="h-12 w-12 text-slate-300 mx-auto" />
                <h3 className="text-lg font-bold text-slate-700">No document requests yet</h3>
                <p className="text-sm text-slate-400 max-w-md mx-auto">
                  Click on any template above to generate your first draft document. It will appear here with its own reference.
                </p>
                <Button className="" onClick={() => setActiveDocTab('templates')}>
                  Generate a Document
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-x-auto">
                {userRequests.map((req) => (
                  <div key={req.id} className="p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 hover:bg-slate-50/60 transition-colors">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold bg-slate-100 text-slate-800 px-3 py-1 rounded-lg">
                          {requestReference(req)}
                        </span>
                        <span className="capitalize text-xs font-semibold bg-primary/10 text-primary px-3 py-1 rounded-full">
                          {req.docType.replace('_', ' ')}
                        </span>
                        
                        {(() => {
                          const status = describeRequestStatus(req);
                          return (
                            <span className={cn(
                              "text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1",
                              status.tone === 'approved' ? "bg-emerald-100 text-emerald-800" :
                              status.tone === 'rejected' ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
                            )}>
                              {status.tone === 'approved' ? <CheckCircle2 className="h-3.5 w-3.5" /> :
                               status.tone === 'rejected' ? <AlertCircle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                              {status.label}
                            </span>
                          );
                        })()}
                      </div>

                      <h4 className="text-xl font-bold text-slate-900">{req.title || `${req.docType.replace('_', ' ')} Draft`}</h4>
                      
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 font-medium">
                        <span>Created: {new Date(req.createdAt).toLocaleDateString()}</span>
                        {(req.rejectedReason || req.rejectionReason) && (
                          <span className="text-red-500 font-bold">Reason: {req.rejectedReason || req.rejectionReason}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      {req.status === 'approved' ? (
                        <Button 
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-6"
                          onClick={() => handleOpenApprovedDoc(req)}
                        >
                          <FileText className="h-4 w-4 mr-2" /> View, Edit & Download PDF
                        </Button>
                      ) : (
                        <>
                          <Button 
                            variant="outline" 
                            className="border-slate-200 text-slate-700 hover:bg-slate-100 px-5"
                            onClick={() => handleOpenLockedDraft(req)}
                          >
                            <Eye className="h-4 w-4 mr-2 text-slate-500" /> View draft
                          </Button>

                          {isAdmin && req.status === 'pending_approval' && (
                            <Button
                              className="bg-evergreen-700 hover:bg-evergreen-800 text-white px-5"
                              onClick={() => handleAdminApproveRequest(req)}
                            >
                              <CheckCircle2 className="h-4 w-4 mr-2" /> Approve and release
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Resume Modal */}
      <Dialog open={activeModal === 'resume'} onOpenChange={(open) => !open && setActiveModal(null)}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-tight">Resume customization</DialogTitle>
            <DialogDescription>Choose how you want to generate your resume.</DialogDescription>
          </DialogHeader>
          <div className="space-y-6 py-4">
            {historyPrompt && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{historyPrompt}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Button 
                variant={resumeMode === 'current' ? 'default' : 'outline'}
                className="h-24 flex flex-col gap-2"
                onClick={() => setResumeMode('current')}
              >
                <FileText className="h-6 w-6" />
                Current Profile
              </Button>
              <Button 
                variant={resumeMode === 'future' ? 'default' : 'outline'}
                className="h-24 flex flex-col gap-2"
                onClick={() => setResumeMode('future')}
              >
                <Sparkles className="h-6 w-6" />
                Future Job
              </Button>
            </div>
            
            {resumeMode === 'future' && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="space-y-2"
              >
                <Label className="text-xs font-semibold text-slate-400">New interview job title</Label>
                <Input 
                  placeholder="e.g. Senior Product Designer" 
                  value={futureJobTitle}
                  onChange={(e) => setFutureJobTitle(e.target.value)}
                  className="rounded-xl h-12"
                />
                <p className="text-[10px] text-slate-400 font-medium italic">
                  AI will alter your current job descriptions to match this future role.
                </p>
              </motion.div>
            )}
          </div>
          <DialogFooter>
            <Button className="w-full" onClick={() => handleGenerate('resume')}>
              Generate Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tailored Resume Modal */}
      <Dialog open={activeModal === 'tailored_resume'} onOpenChange={(open) => !open && setActiveModal(null)}>
        <DialogContent className="sm:max-w-[550px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <Wand2 className="h-6 w-6 text-emerald-600" />
              Tailored Resume Generator
            </DialogTitle>
            <DialogDescription>
              Tailor your resume specifically for a target position, company, or job description.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            {historyPrompt && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{historyPrompt}</p>
              </div>
            )}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Target Job Title *</Label>
              <Input 
                placeholder="e.g. Senior Full Stack Engineer" 
                value={tailoredJobTitle}
                onChange={(e) => setTailoredJobTitle(e.target.value)}
                className="rounded-xl h-12"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Target Company (Optional)</Label>
              <Input 
                placeholder="e.g. Maybank, Petronas, Grab" 
                value={tailoredCompany}
                onChange={(e) => setTailoredCompany(e.target.value)}
                className="rounded-xl h-12"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Job Description / Requirements (Optional)</Label>
              <Textarea 
                placeholder="Paste key responsibilities or requirements from the job posting..." 
                value={tailoredJobDesc}
                onChange={(e) => setTailoredJobDesc(e.target.value)}
                className="rounded-xl min-h-[100px]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button 
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white" 
              onClick={() => handleGenerate('tailored_resume')}
              disabled={!tailoredJobTitle.trim()}
            >
              Generate Tailored Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cover Letter Modal */}
      <Dialog open={activeModal === 'cover_letter'} onOpenChange={(open) => !open && setActiveModal(null)}>
        <DialogContent className="sm:max-w-[500px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-tight">Cover letter details</DialogTitle>
            <DialogDescription>Tell us about the job you're applying for.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Company name</Label>
              <Input 
                placeholder="e.g. Google" 
                value={clCompany}
                onChange={(e) => setClCompany(e.target.value)}
                className="rounded-xl h-12"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Letter Date (Printed on Document)</Label>
              <div className="flex items-center gap-2">
                <Input 
                  type="date"
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                  className="rounded-xl h-12"
                />
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm" 
                  className="text-xs px-3"
                  onClick={() => setDocDate(new Date().toISOString().split('T')[0])}
                >
                  Today
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Job title</Label>
              <Input 
                placeholder="e.g. Software Engineer" 
                value={clJobTitle}
                onChange={(e) => setClJobTitle(e.target.value)}
                className="rounded-xl h-12"
              />
            </div>
          </div>
          <DialogFooter>
            <Button className="w-full" onClick={() => handleGenerate('cover_letter')}>
              Generate Tailored Letter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resignation Modal */}
      <Dialog open={activeModal === 'resignation'} onOpenChange={(open) => !open && setActiveModal(null)}>
        <DialogContent className="sm:max-w-[520px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-tight">Resignation details</DialogTitle>
            <DialogDescription>Professionalize your departure with exact dates.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Document Date Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-400">Document Date (Letter Date)</Label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setDocDate(new Date().toISOString().split('T')[0])}
                    className="text-[10px] font-bold text-primary hover:underline px-1.5 py-0.5 rounded bg-primary/10"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 7);
                      setDocDate(d.toISOString().split('T')[0]);
                    }}
                    className="text-[10px] font-bold text-primary hover:underline px-1.5 py-0.5 rounded bg-primary/10"
                  >
                    +1 Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocDate('2026-09-30')}
                    className="text-[10px] font-bold text-primary hover:underline px-1.5 py-0.5 rounded bg-primary/10"
                  >
                    30/09/2026
                  </button>
                </div>
              </div>
              <Input 
                type="date"
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
                className="rounded-xl h-12 font-medium"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Company to Resign From</Label>
              {profile.experience && profile.experience.length > 0 ? (
                <div className="space-y-2">
                  <Select onValueChange={(val) => {
                    setResignCompany(val);
                    if (val !== '__custom__') setCustomResignCompany('');
                  }} value={resignCompany}>
                    <SelectTrigger className="">
                      <SelectValue placeholder="Select company from your profile" />
                    </SelectTrigger>
                    <SelectContent>
                      {profile.experience.map(exp => (
                        <SelectItem key={exp.id} value={exp.company}>{exp.company}</SelectItem>
                      ))}
                      <SelectItem value="__custom__">+ Enter another company name...</SelectItem>
                    </SelectContent>
                  </Select>
                  {resignCompany === '__custom__' && (
                    <Input 
                      placeholder="e.g. Acme Corporation, Maybank, Grab" 
                      value={customResignCompany}
                      onChange={(e) => setCustomResignCompany(e.target.value)}
                      className="rounded-xl h-12"
                      autoFocus
                    />
                  )}
                </div>
              ) : (
                <Input 
                  placeholder="e.g. Acme Corporation, Maybank, Grab" 
                  value={customResignCompany || resignCompany}
                  onChange={(e) => {
                    setResignCompany(e.target.value);
                    setCustomResignCompany(e.target.value);
                  }}
                  className="rounded-xl h-12"
                />
              )}
            </div>
            
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-400">Notice period</Label>
              <Select onValueChange={setNoticePeriod} value={noticePeriod}>
                <SelectTrigger className="">
                  <SelectValue placeholder="Select period" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7 days">7 Days (1 Week)</SelectItem>
                  <SelectItem value="14 days">14 Days (2 Weeks)</SelectItem>
                  <SelectItem value="30 days">30 Days (1 Month)</SelectItem>
                  <SelectItem value="60 days">60 Days (2 Months)</SelectItem>
                  <SelectItem value="90 days">90 Days (3 Months)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Live Calculated Last Working Day Box */}
            <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/40 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Letter Date:</span>
                <span className="font-bold text-slate-900 dark:text-white">{calculatedResignDates.formattedDate}</span>
              </div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Notice Period:</span>
                <span className="font-bold text-slate-900 dark:text-white">{noticePeriod} ({calculatedResignDates.daysCount} days)</span>
              </div>
              <div className="flex items-center justify-between text-xs pt-1.5 border-t border-indigo-200/60 dark:border-indigo-800/40">
                <span className="text-indigo-600 dark:text-indigo-400 font-bold">Last Day of Work:</span>
                <span className="font-semibold text-indigo-700 dark:text-indigo-300 text-sm">{calculatedResignDates.lastWorkingDay}</span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 italic pt-0.5">
                Calculated automatically based on the selected date. No placeholder brackets will be used.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-400">Reason for Leaving</Label>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  className="h-6 text-[10px] text-primary hover:bg-primary/10"
                  onClick={handleGenerateReason}
                  disabled={isGeneratingReason}
                >
                  {isGeneratingReason ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Sparkles className="h-3 w-3 mr-1" />}
                  AI Generate Reason
                </Button>
              </div>
              <div className="relative">
                <Textarea 
                  placeholder="e.g. I found a better opportunity..." 
                  value={resignReason}
                  onChange={(e) => setResignReason(e.target.value)}
                  className="rounded-xl min-h-[100px] pr-12"
                />
                <Button 
                  size="icon" 
                  variant="ghost" 
                  className="absolute bottom-2 right-2 h-8 w-8 text-primary hover:bg-primary/10"
                  onClick={handleProfessionalize}
                  disabled={isProfessionalizing || !resignReason.trim()}
                  title="Professionalize with AI"
                >
                  {isProfessionalizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-[10px] text-slate-400 font-medium italic">
                Click the wand to professionalize your reason.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button className="w-full" onClick={() => handleGenerate('resignation')}>
              Generate Resignation Letter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {activeDocTab === 'templates' && allGeneratedDocs.length > 0 && (
        <div className="space-y-6 pt-6 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="bg-primary/10 p-2.5 rounded-2xl shadow-inner">
                <History className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-heading font-bold tracking-tight text-slate-900">Recently generated documents</h2>
                <p className="text-xs text-slate-500 font-medium">Quick access to your latest career documents</p>
              </div>
            </div>
            <Button 
              variant="outline" 
              size="sm" 
              className="text-xs border-slate-300 text-slate-700 hover:bg-slate-100 w-fit"
              onClick={() => setActiveDocTab('generated')}
            >
              View All ({allGeneratedDocs.length}) <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <AnimatePresence>
              {allGeneratedDocs.slice(0, 6).map((doc) => {
                const typeLabel = doc.type === 'tailored_resume' ? 'Tailored Resume' :
                                  doc.type === 'cover_letter' ? 'Cover Letter' :
                                  doc.type === 'resignation' ? 'Resignation Letter' : 'Standard Resume';
                return (
                  <motion.div
                    key={doc.id}
                    initial={{ opacity: 0, scale: 0.95, y: 15 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    whileHover={{ y: -3 }}
                    className="pe-card p-6 hover:border-primary/40 transition-all flex flex-col justify-between group"
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-3.5">
                        <div className="bg-slate-900 p-3 rounded-2xl text-primary shrink-0 group-hover:scale-105 transition-transform">
                          <FileText className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="font-heading font-bold text-base text-slate-900 line-clamp-1 group-hover:text-primary transition-colors">
                            {doc.position || typeLabel}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] font-semibold text-slate-400">{typeLabel}</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-[10px] text-slate-400 font-semibold">{doc.date}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                      <div className="flex items-center gap-1.5 flex-1">
                        <Button 
                          size="sm" 
                          className="bg-primary hover:bg-primary/90 text-white text-xs h-8 px-3 flex-1"
                          onClick={() => handleOpenPreview(doc)}
                        >
                          <Eye className="h-3.5 w-3.5 mr-1" /> View & Edit
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline"
                          className="border-slate-200 text-xs h-8 px-2"
                          onClick={() => handleOpenPreview(doc)}
                          title="Download PDF"
                        >
                          <Download className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline"
                          className={cn(
                            "rounded-xl font-bold border-slate-200 text-xs h-8 px-2 transition-all",
                            copiedDocId === doc.id ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "text-slate-700"
                          )}
                          onClick={() => handleCopyDocText(doc)}
                          title="Copy text"
                        >
                          {copiedDocId === doc.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-600" />}
                        </Button>
                      </div>
                      <Button 
                        size="icon" 
                        variant="ghost" 
                        className="rounded-xl h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
                        onClick={() => setDocToDelete({ id: doc.id, title: doc.position || typeLabel })}
                        title="Delete Document"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* In-app Document Deletion Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!docToDelete}
        onClose={() => setDocToDelete(null)}
        onConfirm={confirmDeleteDoc}
        title={docToDelete?.title || 'Document'}
        isDeleting={isDeletingDoc}
      />

      <DocumentPreviewer 
        isOpen={isPreviewOpen} 
        onClose={() => {
          setIsPreviewOpen(false);
          setDraftDoc(null);
        }} 
        document={previewDoc} 
        profile={profile}
        isDraft={!!draftDoc}
        onSave={handleSaveDraft}
      />

      {/* Protected draft viewer (locked until approved) */}
      {selectedRequest && (
        <ProtectedDocumentViewer
          isOpen={isLockedViewerOpen}
          onClose={() => setIsLockedViewerOpen(false)}
          request={selectedRequest}
          adminConfig={adminConfig}
          isAdmin={isAdmin}
          onAdminApprove={() => handleAdminApproveRequest(selectedRequest)}
          onApprovedOpen={() => {
            setIsLockedViewerOpen(false);
            handleOpenApprovedDoc(selectedRequest);
          }}
        />
      )}

    </div>
  );
}
