import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import { UserProfile } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  X,
  Send,
  Sparkles,
  Bot,
  Loader2,
  Minimize2,
  Maximize2,
  User,
  FileText,
  Terminal,
  ShieldCheck,
  Trash2,
  Paperclip,
  LayoutGrid,
  Menu,
  BrainCircuit,
  Activity,
  Zap,
  Target,
  SlidersHorizontal,
  MessageSquare,
  Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { updateLocalProfileField } from '@/lib/profileStorage';
import { cn } from '@/lib/utils';
import { calculateReadinessScore, getProfileTips } from '@/lib/profileUtils';
import { checkFeatureAccess } from '@/lib/limits';
import { sendChatTurn, ChatTaskMode } from '@/lib/gemini';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isAction?: boolean;
  roleLabel?: string;
  taskMode?: ChatTaskMode;
  modelUsed?: string;
  timestamp: number;
}

interface RolePreset {
  id: string;
  name: string;
  badge: string;
  defaultMode: ChatTaskMode;
  enableTools: boolean;
  systemInstruction: string;
  starterPrompts: string[];
}

interface AIAssistantProps {
  profile: UserProfile | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

const RECOMMENDED_COURSES = [
  { name: "Google Data Analytics", link: "https://www.coursera.org/professional-certificates/google-data-analytics" },
  { name: "Meta Front-End Developer", link: "https://www.coursera.org/professional-certificates/meta-front-end-developer" },
  { name: "AWS Cloud Practitioner", link: "https://explore.skillbuilder.aws/learn/course/external/view/elearning/134" }
];

const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'strategist',
    name: 'Career Strategist',
    badge: 'General',
    defaultMode: 'general',
    enableTools: true,
    systemInstruction:
      'You are ProEase Career Strategist, an executive career advisor. Provide clear, structured, actionable career guidance tailored to the user profile, highlighting measurable achievements and positioning.',
    starterPrompts: [
      'Review my profile readiness',
      'How can I improve my career summary?',
      'Suggest 3 high-impact skills to add'
    ]
  },
  {
    id: 'analyst',
    name: 'Deep Reasoner',
    badge: 'Deep Reasoning',
    defaultMode: 'reasoning',
    enableTools: false,
    systemInstruction:
      'You are a Deep Career & Document Reasoning Analyst. Break down complex career transitions, job descriptions, resume gaps, and form requirements step by step with thorough logical analysis.',
    starterPrompts: [
      'Analyze gaps in my career trajectory',
      'Build a 90-day transition roadmap',
      'Compare my profile against senior roles'
    ]
  },
  {
    id: 'copilot',
    name: 'Workspace Copilot',
    badge: 'Interactive',
    defaultMode: 'complex',
    enableTools: true,
    systemInstruction:
      'You are an interactive Workspace Copilot inside ProEase. Help the user execute multi-step workflows such as updating profile fields, navigating workspace sections, and launching document generation using your available tools.',
    starterPrompts: [
      'Navigate to Document Vault',
      'Generate a tailored resume',
      'Run career path analysis'
    ]
  },
  {
    id: 'concierge',
    name: 'Fast Concierge',
    badge: 'Fast',
    defaultMode: 'fast',
    enableTools: false,
    systemInstruction:
      'You are a concise, high-speed Career Concierge. Give direct, punchy, bulleted answers in under 4 sentences unless asked for more detail.',
    starterPrompts: [
      'Write a 2-line LinkedIn bio',
      'Quick tips for cover letters',
      'Check my readiness score'
    ]
  }
];

const TASK_MODE_META: Record<ChatTaskMode, { label: string; short: string; icon: any }> = {
  general: { label: 'General (Gemini 4 Hydrogen)', short: 'General', icon: Sparkles },
  reasoning: { label: 'Deep Reasoning (XHIGH)', short: 'Deep Reason', icon: BrainCircuit },
  complex: { label: 'Interactive (Tools)', short: 'Interactive', icon: Target },
  fast: { label: 'Fast (3.1 Flash-Lite)', short: 'Fast', icon: Zap }
};

const AI_TOOLS = [
  {
    name: "update_profile",
    description: "Updates specific fields in the user's professional profile (e.g., summary, skills, contact info).",
    parameters: {
      type: "OBJECT",
      properties: {
        field: {
          type: "STRING",
          description: "The profile field to update.",
          enum: ["professionalSummary", "skills", "displayName", "phone", "website", "linkedin"]
        },
        value: {
          type: "STRING",
          description: "The new content or value for the field."
        }
      },
      required: ["field", "value"]
    }
  },
  {
    name: "navigate_to",
    description: "Navigates the user interface to a specific app section/tab.",
    parameters: {
      type: "OBJECT",
      properties: {
        tab: {
          type: "STRING",
          description: "Target tab identifier.",
          enum: ["overview", "profile", "documents", "interview", "career"]
        }
      },
      required: ["tab"]
    }
  },
  {
    name: "generate_document",
    description: "Starts the generation process for career-related documents.",
    parameters: {
      type: "OBJECT",
      properties: {
        type: {
          type: "STRING",
          description: "Document type to generate.",
          enum: ["resume", "cover_letter", "resignation_letter"]
        }
      },
      required: ["type"]
    }
  },
  {
    name: "analyze_career_path",
    description: "Provides a deep analysis of course recommendations and profile gaps.",
    parameters: {
      type: "OBJECT",
      properties: {}
    }
  }
];

export function AIAssistant({ profile, activeTab, setActiveTab }: AIAssistantProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showRolePanel, setShowRolePanel] = useState(false);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  const [activeRoleId, setActiveRoleId] = useState<string>('strategist');
  const [taskMode, setTaskMode] = useState<ChatTaskMode>('general');
  const [customSystemPrompt, setCustomSystemPrompt] = useState<string>(ROLE_PRESETS[0].systemInstruction);

  const activeRole = useMemo(
    () => ROLE_PRESETS.find(r => r.id === activeRoleId) || ROLE_PRESETS[0],
    [activeRoleId]
  );

  const readinessScore = useMemo(() => calculateReadinessScore(profile), [profile]);
  const profileTips = useMemo(() => getProfileTips(profile), [profile]);

  const storageKey = useMemo(
    () => `proease_gemini_chat_v1_${profile?.uid || 'guest'}`,
    [profile?.uid]
  );

  const [messages, setMessages] = useState<Message[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Listen for Navbar or external open trigger
  useEffect(() => {
    const handleOpen = () => {
      setIsOpen(true);
      setIsMinimized(false);
    };
    window.addEventListener('open_ai_chatbot', handleOpen);
    return () => window.removeEventListener('open_ai_chatbot', handleOpen);
  }, []);

  // Load persisted conversation history
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          return;
        }
      }
    } catch {
      // Ignore parse errors
    }

    const welcome =
      readinessScore < 40
        ? "Hello! I'm your **Gemini Career Chatbot**. Your profile readiness is currently **" +
          readinessScore +
          "%**—we can strengthen your experience, skills, or auto-fill forms together. Pick a role above or ask me anything!"
        : "Welcome back! I'm your **Gemini Career Chatbot** (Readiness: **" +
          readinessScore +
          "%**). Switch roles anytime for **Deep Reasoning**, **Interactive Workspace Tools**, or **Fast** answers. How can I help?";

    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: welcome,
        roleLabel: activeRole.name,
        taskMode: activeRole.defaultMode,
        timestamp: Date.now()
      }
    ]);
  }, [storageKey]);

  // Persist conversation history
  useEffect(() => {
    if (messages.length > 0) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(messages.slice(-50)));
      } catch {
        // Ignore quota errors
      }
    }
  }, [messages, storageKey]);

  const scrollToBottom = useCallback(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (isOpen && !isMinimized) {
      scrollToBottom();
    }
  }, [messages, isTyping, isOpen, isMinimized, scrollToBottom]);

  const handleSelectRole = (preset: RolePreset) => {
    setActiveRoleId(preset.id);
    setTaskMode(preset.defaultMode);
    setCustomSystemPrompt(preset.systemInstruction);
    setShowRolePanel(false);
    setMessages(prev => [
      ...prev,
      {
        id: `role-${Date.now()}`,
        role: 'assistant',
        content: `Switched active role to **${preset.name}** (${TASK_MODE_META[preset.defaultMode].short}). Ready for your next prompt!`,
        isAction: true,
        roleLabel: preset.name,
        taskMode: preset.defaultMode,
        timestamp: Date.now()
      }
    ]);
  };

  const clearChat = () => {
    const resetMsg: Message = {
      id: Date.now().toString(),
      role: 'assistant',
      content: `Started a fresh multi-turn thread as **${activeRole.name}**. What would you like to work on?`,
      roleLabel: activeRole.name,
      taskMode,
      timestamp: Date.now()
    };
    setMessages([resetMsg]);
    try {
      localStorage.setItem(storageKey, JSON.stringify([resetMsg]));
    } catch {}
    setIsMenuOpen(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsMenuOpen(false);

    let snippet = '';
    try {
      if (file.type.startsWith('text/') || file.name.endsWith('.txt') || file.name.endsWith('.md')) {
        const text = await file.text();
        snippet = text.slice(0, 3500);
      }
    } catch {}

    const userPrompt = snippet
      ? `I attached "${file.name}". Please analyze this document content:\n\n${snippet}`
      : `I attached a document named "${file.name}" (${Math.round(file.size / 1024)} KB). How should we process or optimize it for my career profile?`;

    await sendMessageText(userPrompt, `[Attached: ${file.name}]`);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeTool = async (name: string, args: any) => {
    if (!profile) return "Please sign in to perform workspace actions.";

    try {
      switch (name) {
        case 'analyze_career_path': {
          const links = RECOMMENDED_COURSES.map(c => `• [${c.name}](${c.link})`).join('\n');
          return `**Strategic Analysis Complete** (${readinessScore}% Readiness)\n\nRecommended resources:\n${links}\n\n**Next Steps:** ${profileTips.join(', ') || 'Keep your Career Vault up to date.'}`;
        }

        case 'update_profile': {
          const { field, value } = args;
          const currentVal = (profile as any)[field];

          if (field === 'skills') {
            const skills = Array.isArray(currentVal) ? currentVal : [];
            if (!skills.includes(value)) {
              await updateLocalProfileField(profile.uid, { skills: [...skills, value], updatedAt: new Date() });
              return `Added **"${value}"** to your profile skills.`;
            }
            return `Skill **"${value}"** is already in your profile.`;
          } else {
            await updateLocalProfileField(profile.uid, { [field]: value, updatedAt: new Date() });
            return `Updated your profile field **${field}**.`;
          }
        }

        case 'navigate_to': {
          setActiveTab(args.tab);
          return `Switched workspace view to **${String(args.tab).toUpperCase()}**.`;
        }

        case 'generate_document': {
          setActiveTab('documents');
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('ai_generate_doc', { detail: { type: args.type } }));
          }, 500);
          return `Opened Document Studio to generate **${String(args.type).replace('_', ' ').toUpperCase()}**.`;
        }

        default:
          return "Unknown workspace tool.";
      }
    } catch (err: any) {
      console.error("Tool Execution Failed:", err);
      return `Unable to execute **${name}**: ${err.message}`;
    }
  };

  const sendMessageText = async (textToSend: string, displayOverride?: string) => {
    const text = textToSend.trim();
    if (!text || isTyping) return;

    const access = await checkFeatureAccess('aiAssistant', profile);
    if (!access.allowed) {
      setMessages(prev => [
        ...prev,
        { id: Date.now().toString(), role: 'user', content: displayOverride || text, timestamp: Date.now() },
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `**Feature Restricted**\n\n${access.message}\n\nPlease upgrade or contact your administrator.`,
          timestamp: Date.now() + 1
        }
      ]);
      setInput('');
      return;
    }

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: displayOverride || text,
      timestamp: Date.now()
    };

    // Build clean multi-turn conversation history excluding system/action banners
    const history = messages
      .filter(m => !m.isAction && m.id !== 'welcome' && m.content.trim().length > 0)
      .slice(-20)
      .map(m => ({
        role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        parts: [{ text: m.content }]
      }));

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsTyping(true);

    try {
      const result = await sendChatTurn({
        history,
        message: text,
        systemInstruction: customSystemPrompt,
        taskMode,
        activeTab,
        profile,
        readinessScore,
        profileTipsList: profileTips,
        tools: activeRole.enableTools ? [{ functionDeclarations: AI_TOOLS }] : undefined
      });

      const { text: aiText, functionCalls, modelUsed } = result;

      if (functionCalls && functionCalls.length > 0) {
        for (const call of functionCalls) {
          const actionMsg: Message = {
            id: `action-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            content: `Running tool: \`${call.name}\``,
            isAction: true,
            roleLabel: activeRole.name,
            taskMode,
            modelUsed,
            timestamp: Date.now()
          };
          setMessages(prev => [...prev, actionMsg]);

          const feedback = await executeTool(call.name, call.args);
          setMessages(prev => [
            ...prev,
            {
              id: `feedback-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: 'assistant',
              content: feedback,
              roleLabel: activeRole.name,
              taskMode,
              modelUsed,
              timestamp: Date.now()
            }
          ]);
        }
      } else {
        setMessages(prev => [
          ...prev,
          {
            id: Date.now().toString(),
            role: 'assistant',
            content: aiText || "I didn't receive a response. Please try asking again.",
            roleLabel: activeRole.name,
            taskMode,
            modelUsed,
            timestamp: Date.now()
          }
        ]);
      }
    } catch (err: any) {
      console.error("Chat Interaction Failed:", err);
      setMessages(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err.message || "I'm having trouble connecting right now. Please try again in a moment.",
          roleLabel: activeRole.name,
          taskMode,
          timestamp: Date.now()
        }
      ]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleSend = () => sendMessageText(input);

  return (
    <div className="no-print fixed bottom-4 right-4 z-[100] font-sans sm:bottom-6 sm:right-6">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 32, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: "spring", damping: 26, stiffness: 300 }}
            className={cn(
              "mb-4 flex flex-col shadow-[0_32px_90px_-20px_rgba(15,23,42,0.35)] bg-white rounded-2xl overflow-hidden border border-slate-200 transition-all duration-200",
              isExpanded
                ? "w-[min(680px,calc(100vw-2rem))]"
                : "w-[min(450px,calc(100vw-2rem))]",
              isMinimized ? "h-20" : "h-[min(680px,calc(100dvh-6rem))]"
            )}
          >
            {/* Header */}
            <div className="brand-surface px-5 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <div className="bg-brass-300/15 ring-1 ring-brass-300/40 p-2.5 rounded-xl">
                    <Bot className="h-5 w-5 text-brass-200" />
                  </div>
                </div>
                <div className="min-w-0">
                  <h3 className="text-white text-sm font-semibold tracking-tight flex items-center gap-2 truncate">
                    Career Advisor AI
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brass-300/15 text-brass-100 border border-brass-300/30">
                      {activeRole.name}
                    </span>
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <p className="text-[10px] text-slate-400 font-semibold truncate">
                      {TASK_MODE_META[taskMode].label}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  title="Role & System Instruction"
                  className={cn(
                    "rounded-xl h-9 w-9",
                    showRolePanel ? "bg-indigo-600 text-white" : "hover:bg-white/10 text-slate-400 hover:text-white"
                  )}
                  onClick={() => setShowRolePanel(!showRolePanel)}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title={isExpanded ? "Compact Width" : "Expand Width"}
                  className="rounded-xl hover:bg-white/10 text-slate-400 hover:text-white h-9 w-9 hidden sm:inline-flex"
                  onClick={() => setIsExpanded(!isExpanded)}
                >
                  {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title={isMinimized ? "Restore" : "Minimize"}
                  className="rounded-xl hover:bg-white/10 text-slate-400 hover:text-white h-9 w-9"
                  onClick={() => setIsMinimized(!isMinimized)}
                >
                  <Minimize2 className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Close"
                  className="rounded-xl hover:bg-red-500/20 text-slate-400 hover:text-red-400 h-9 w-9"
                  onClick={() => setIsOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {!isMinimized && (
              <>
                {/* Role & Task Mode Bar */}
                <div className="bg-slate-900 px-4 py-2.5 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
                  {ROLE_PRESETS.map((preset) => {
                    const isSelected = preset.id === activeRoleId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectRole(preset)}
                        className={cn(
                          "px-3 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all flex items-center gap-1.5",
                          isSelected
                            ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                            : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                        {preset.name}
                      </button>
                    );
                  })}
                </div>

                {/* Collapsible System Instruction & Task Tier Drawer */}
                <AnimatePresence>
                  {showRolePanel && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="bg-slate-50 border-b border-slate-200 overflow-hidden shrink-0"
                    >
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block mb-1.5">
                            Task Tier (Model & Thinking Depth)
                          </label>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {(Object.keys(TASK_MODE_META) as ChatTaskMode[]).map((modeKey) => {
                              const meta = TASK_MODE_META[modeKey];
                              const ModeIcon = meta.icon;
                              return (
                                <button
                                  key={modeKey}
                                  type="button"
                                  onClick={() => setTaskMode(modeKey)}
                                  className={cn(
                                    "px-2.5 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all",
                                    taskMode === modeKey
                                      ? "bg-slate-900 text-white border-slate-900"
                                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                  )}
                                >
                                  <ModeIcon className="h-3 w-3 shrink-0" />
                                  <span>{meta.short}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block mb-1">
                            Active System Instruction (Role Prompt)
                          </label>
                          <textarea
                            value={customSystemPrompt}
                            onChange={(e) => setCustomSystemPrompt(e.target.value)}
                            rows={2}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                            placeholder="Define the chatbot's specific role and behavior..."
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Scrollable Message Thread */}
                <div className="flex-1 overflow-hidden relative bg-slate-50/70">
                  <ScrollArea className="h-full w-full">
                    <div className="p-5 space-y-5">
                      {/* Context Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                        <div className="flex flex-wrap gap-1.5">
                          <div className="bg-white border border-slate-200/80 rounded-full px-2.5 py-1 flex items-center gap-1.5 shadow-xs">
                            <Activity className="h-3 w-3 text-primary" />
                            <span className="text-[10px] font-bold text-slate-700">{readinessScore}% Ready</span>
                          </div>
                          <div className="bg-white border border-slate-200/80 rounded-full px-2.5 py-1 flex items-center gap-1.5 shadow-xs">
                            <LayoutGrid className="h-3 w-3 text-slate-400" />
                            <span className="text-[10px] font-bold text-slate-600 capitalize">{activeTab}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={clearChat}
                          className="text-[10px] font-bold text-slate-400 hover:text-red-500 flex items-center gap-1 transition-colors"
                          title="Reset conversation"
                        >
                          <Trash2 className="h-3 w-3" /> New Thread
                        </button>
                      </div>

                      {messages.map((m) => (
                        <motion.div
                          key={m.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={cn("flex", m.role === 'user' ? 'justify-end' : 'justify-start')}
                        >
                          <div className={cn("max-w-[88%] relative group", m.role === 'user' ? 'text-right' : 'text-left')}>
                            {m.role === 'assistant' && !m.isAction && (
                              <div className="flex items-center gap-1.5 mb-1 pl-1">
                                <span className="text-[10px] font-semibold text-indigo-600 uppercase tracking-wider">
                                  {m.roleLabel || activeRole.name}
                                </span>
                                {m.modelUsed && (
                                  <span className="text-[9px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                                    {m.modelUsed}
                                  </span>
                                )}
                              </div>
                            )}

                            <div
                              className={cn(
                                "px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-xs transition-all text-left",
                                m.role === 'user'
                                  ? "bg-slate-900 text-white rounded-tr-xs shadow-md font-medium whitespace-pre-wrap"
                                  : m.isAction
                                    ? "bg-indigo-50/70 border border-indigo-200/70 text-indigo-700 text-xs font-semibold"
                                    : "bg-white text-slate-800 rounded-tl-xs border border-slate-200/80"
                              )}
                            >
                              {m.isAction && <Terminal className="h-3.5 w-3.5 inline mr-1.5 align-text-bottom text-indigo-500" />}
                              {m.role === 'user' ? (
                                m.content
                              ) : (
                                <div className="prose prose-sm prose-slate max-w-none prose-p:my-1 prose-ul:my-1 prose-li:my-0.5 prose-headings:my-1.5">
                                  <ReactMarkdown>{m.content}</ReactMarkdown>
                                </div>
                              )}
                            </div>
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-1 block px-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </motion.div>
                      ))}

                      {isTyping && (
                        <div className="flex justify-start">
                          <div className="bg-white px-4 py-3 rounded-2xl rounded-tl-xs border border-slate-200 shadow-xs flex items-center gap-2">
                            <div className="flex gap-1.5">
                              {[0, 1, 2].map(i => (
                                <motion.div
                                  key={i}
                                  animate={{ scale: [1, 1.35, 1], opacity: [0.35, 1, 0.35] }}
                                  transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.2 }}
                                  className="w-1.5 h-1.5 bg-indigo-600 rounded-full"
                                />
                              ))}
                            </div>
                            <span className="text-[11px] font-semibold text-slate-500">
                              {taskMode === 'reasoning' ? 'Deep reasoning...' : 'Thinking...'}
                            </span>
                          </div>
                        </div>
                      )}
                      <div ref={messagesEndRef} className="h-2" />
                    </div>
                  </ScrollArea>
                </div>

                {/* Starter Prompts */}
                {!isTyping && messages.length <= 2 && (
                  <div className="px-4 py-2 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto shrink-0">
                    {activeRole.starterPrompts.map((promptText, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => sendMessageText(promptText)}
                        className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 text-[11px] font-semibold whitespace-nowrap transition-colors"
                      >
                        {promptText}
                      </button>
                    ))}
                  </div>
                )}

                {/* Input Controls */}
                <div className="p-4 bg-white border-t border-slate-200 relative shrink-0">
                  <AnimatePresence>
                    {isMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.96 }}
                        className="absolute bottom-full left-4 right-4 mb-3 p-3 bg-white border border-slate-200 rounded-2xl shadow-sm z-[110]"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            variant="ghost"
                            className="h-11 rounded-xl justify-start font-bold text-xs text-slate-700 hover:bg-slate-100"
                            onClick={() => { fileInputRef.current?.click(); setIsMenuOpen(false); }}
                          >
                            <Paperclip className="h-4 w-4 mr-2 text-primary" />
                            Attach Text File
                          </Button>
                          <Button
                            variant="ghost"
                            className="h-11 rounded-xl justify-start font-bold text-xs text-red-600 hover:bg-red-50"
                            onClick={clearChat}
                          >
                            <Trash2 className="h-4 w-4 mr-2 text-red-500" />
                            Clear History
                          </Button>
                          <Button
                            variant="ghost"
                            className="h-11 rounded-xl justify-start font-bold text-xs text-slate-700 hover:bg-slate-100"
                            onClick={() => { setActiveTab('profile'); setIsMenuOpen(false); }}
                          >
                            <User className="h-4 w-4 mr-2 text-slate-400" />
                            My Profile
                          </Button>
                          <Button
                            variant="ghost"
                            className="h-11 rounded-xl justify-start font-bold text-xs text-slate-700 hover:bg-slate-100"
                            onClick={() => { setActiveTab('documents'); setIsMenuOpen(false); }}
                          >
                            <FileText className="h-4 w-4 mr-2 text-slate-400" />
                            Documents
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex gap-2 items-center">
                    <Button
                      variant="outline"
                      size="icon"
                      className={cn(
                        "h-11 w-11 rounded-xl border-slate-200 shrink-0 transition-all",
                        isMenuOpen ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-500"
                      )}
                      onClick={() => setIsMenuOpen(!isMenuOpen)}
                    >
                      <Menu className="h-5 w-5" />
                    </Button>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSend();
                      }}
                      className="relative flex-1"
                    >
                      <Input
                        placeholder={`Ask ${activeRole.name}...`}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        className="h-11 bg-slate-100 border-transparent rounded-xl pr-12 focus-visible:ring-primary font-medium text-slate-900"
                        disabled={isTyping}
                      />
                      <Button
                        type="submit"
                        aria-label="Send message"
                        size="icon"
                        disabled={!input.trim() || isTyping}
                        className="absolute right-1 top-1 h-9 w-9 rounded-lg shadow-sm"
                      >
                        {isTyping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    </form>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[10px] font-semibold text-slate-400 px-1">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="h-3 w-3 text-emerald-500" />
                      Multi-Turn Gemini Chat
                    </span>
                    <span>{messages.length} messages in thread</span>
                  </div>
                </div>
              </>
            )}

            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              onChange={handleFileUpload}
              accept=".txt,.md,.csv,.json"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!isOpen && (
        <motion.div layoutId="fab" className="relative">
          <Button
            size="lg"
            className="h-12 px-4 sm:h-14 sm:px-5 rounded-full shadow-[0_18px_40px_-12px_rgba(8,34,29,0.55)] bg-evergreen-800 hover:bg-evergreen-700 border border-brass-300/30 transition-colors duration-200 flex items-center gap-2.5 text-white font-semibold"
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
            }}
          >
            <MessageSquare className="h-5 w-5 text-brass-200" />
            <span className="text-sm">Ask the advisor</span>
          </Button>
          <div className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white"></span>
          </div>
        </motion.div>
      )}
    </div>
  );
}
