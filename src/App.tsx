import { SignInScreen } from './components/common/SignInScreen';
import React, { useState, useEffect, useRef } from 'react';
import { auth, signInWithGoogle, completeRedirectSignIn, logout, db } from './lib/firebase';
import { describeSignInError, isSilentSignInCode } from './lib/signInErrors';
import { isAuthorizedHost } from './lib/hostGuard';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { getLocalProfile, mergeUserProfile } from './lib/profileStorage';
import {
  PROFILE_FORM_FIELD_IDS,
  ProfileFieldId,
  clearProfileLoadedEvent,
  dispatchProfileLoadedEvent,
} from './lib/profileEvents';
import { UserProfile, AdminConfig } from './types';
import { APP_FEATURES } from './lib/constants';
import { Navbar } from './components/layout/Navbar';
import { Overview } from './components/dashboard/Overview';
import { DocumentEditor } from './components/workspace/DocumentEditor';
import { CareerVault } from './components/profile/CareerVault';
import { ProfileEditor } from './components/profile/ProfileEditor';
import { InterviewPrep } from './components/interview/InterviewPrep';
import { AdminPanel } from './components/admin/AdminPanel';
import { AIAssistant } from './components/ai/AIAssistant';
import { ScheduleMonitor } from './components/workspace/ScheduleMonitor';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { LogIn, Loader2, PenTool, AlertCircle, ShieldCheck, Share2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import { AppFooter, CareerAdvisorLogo, ProEaseLabsMark } from './components/brand/ProEaseLabsMark';
import { GateScreen } from './components/common/GateScreen';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [initializationError, setInitializationError] = useState('');
  const [isWhitelisted, setIsWhitelisted] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [hasRequested, setHasRequested] = useState(false);
  const [isNewUser, setIsNewUser] = useState(false);
  const [isRemix, setIsRemix] = useState(() => !isAuthorizedHost(window.location.hostname, window.location.pathname));
  const [gateError, setGateError] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [adminConfig, setAdminConfig] = useState<AdminConfig | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;

  useEffect(() => {
    if (!user) {
      setAdminConfig(null);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'admin_config', 'global'), 
      (snap) => {
        if (snap.exists()) {
          setAdminConfig(snap.data() as AdminConfig);
        }
      }, 
      (error) => {
        // Silently handle permission denial or network errors on sign-out/state change
        console.warn("Could not listen to admin config:", error.message);
      }
    );
    return () => unsub();
  }, [user]);

  useEffect(() => {
    const validFieldSet = new Set<string>(PROFILE_FORM_FIELD_IDS);
    const handleLocalUpdate = (e: CustomEvent<{ uid?: string; updatedKeys?: string[] }>) => {
      const uid = e.detail?.uid;
      if (uid && auth.currentUser && uid === auth.currentUser.uid) {
        const currentLocal = getLocalProfile(uid);
        const requestedKeys = (e.detail?.updatedKeys || []).filter((k): k is ProfileFieldId =>
          validFieldSet.has(k)
        );
        if (e.detail?.updatedKeys?.length && requestedKeys.length === 0) {
          // Activity-only writes must not replace editable profile fields with
          // default arrays from an otherwise empty local cache.
          if (e.detail.updatedKeys.includes('activities')) {
            setProfile(previous => previous ? { ...previous, activities: currentLocal.activities || [] } : previous);
          }
          return;
        }
        const targetFields = requestedKeys.length > 0 ? requestedKeys : PROFILE_FORM_FIELD_IDS;
        const merged = mergeUserProfile(currentLocal, profileRef.current, auth.currentUser);
        // A local edit must win over the previous cloud snapshot, including
        // intentionally cleared fields. Identity/permission fields stay untouched.
        for (const field of targetFields) {
          if (field !== 'email' && currentLocal[field] !== undefined) {
            (merged as unknown as Record<string, unknown>)[field] = currentLocal[field];
          }
        }
        setProfile(merged);
        dispatchProfileLoadedEvent(merged, 'local', targetFields);
      }
    };
    window.addEventListener('local-profile-updated', handleLocalUpdate as EventListener);
    return () => {
      window.removeEventListener('local-profile-updated', handleLocalUpdate as EventListener);
    };
  }, []);

  useEffect(() => {
    // A phone or blocked-popup sign-in comes back to this page; finish it and show any error.
    completeRedirectSignIn().catch((error) => {
      const code = (error as { code?: string }).code;
      if (!isSilentSignInCode(code)) setSignInError(describeSignInError(code, window.location.hostname));
    });

    let unsubscribeSnapshot: (() => void) | undefined;
    let active = true;
    let authRevision = 0;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      const revision = ++authRevision;
      const isCurrent = () => active && revision === authRevision;
      setUser(user);
      setLoading(true);
      setInitializationError('');
      setGateError('');
      setIsBlocked(false);
      setIsWhitelisted(false);
      setHasRequested(false);
      setIsNewUser(false);
      setProfile(null);
      setActiveTab('overview');
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = undefined;
      }

      if (user) {
        try {
          const email = user.email?.toLowerCase().trim() || '';
          const superAdmin = 'arvin8786@gmail.com';
          const isSuper = email === superAdmin;
          
          // Block Check
          const blockedDoc = doc(db, 'blocked_emails', email);
          const blockedSnap = await getDoc(blockedDoc);
          if (!isCurrent()) return;
          if (blockedSnap.exists()) {
            setIsBlocked(true);
            setLoading(false);
            return;
          }

          // Request Check
          const requestDoc = doc(db, 'access_requests', email);
          const requestSnap = await getDoc(requestDoc);
          if (!isCurrent()) return;
          setHasRequested(requestSnap.exists());

          // Whitelist Check - Super Admin bypasses DB check for speed/reliability
          let allowed = isSuper;
          
          if (!allowed) {
            const whitelistDoc = doc(db, 'whitelist', email);
            const whitelistSnap = await getDoc(whitelistDoc);
            if (!isCurrent()) return;
            allowed = whitelistSnap.exists();
          }

          setIsWhitelisted(allowed);

          if (!allowed) {
            setLoading(false);
            return;
          }

          const userDoc = doc(db, 'users', user.uid);
          const docSnap = await getDoc(userDoc);
          if (!isCurrent()) return;
          
          const localData = getLocalProfile(user.uid);
          
          if (!docSnap.exists()) {
            setIsNewUser(true);
            setLoading(false);
            return;
          } else {
            // Ensure admin/owner status is synced for super admin
            const currentProfile = docSnap.data();
            const isAdminByRole = currentProfile.role === 'owner' || currentProfile.role === 'moderator';
            const updates: any = {};
            
            if (isSuper && currentProfile.role !== 'owner') {
              updates.role = 'owner';
              updates.isAdmin = true;
            } else if (isSuper && currentProfile.isAdmin !== true) {
              updates.isAdmin = true;
            }
            
            if (Object.keys(updates).length > 0) {
              await updateDoc(userDoc, updates);
              if (!isCurrent()) return;
            }

            const initialProfile = mergeUserProfile(
              localData,
              { ...currentProfile, ...updates },
              user
            );
            setProfile(initialProfile);
            dispatchProfileLoadedEvent(initialProfile, 'firestore');

            // Listen for real-time updates (only strictly for Plan, Admin, Identity changes)
            unsubscribeSnapshot = onSnapshot(userDoc, (doc) => {
              if (!isCurrent()) return;
              const cloudIdentity = doc.data();
              if (cloudIdentity) {
                const currentLocal = getLocalProfile(user.uid);
                const merged = mergeUserProfile(currentLocal, cloudIdentity, user);
                setProfile(merged);
                dispatchProfileLoadedEvent(merged, 'firestore');
              }
            }, (error) => {
              // Ignore standard permission errors that occur immediately on sign-out
              if (error.code !== 'permission-denied' && auth.currentUser) {
                console.warn('Profile subscription failed:', error.code);
              }
            });
          }

          // Initialize Admin Config (Super-Admin only)
          if (isSuper) {
            const adminDoc = doc(db, 'admin_config', 'global');
            const adminSnap = await getDoc(adminDoc);
            if (!isCurrent()) return;
            if (!adminSnap.exists()) {
              const initialTiers: Record<string, string[]> = {};
              const initialExpiry: Record<string, number> = { 
                freeTrial: 7,
                free: 0, // 0 = Lifetime/Never
                pro: 30
              };
              const initialFeatures: Record<string, boolean> = {};

              APP_FEATURES.forEach(f => {
                initialFeatures[f.id] = true;
                initialExpiry[f.id] = 0;
                if (['resignationGeneration', 'interviewPrep', 'aiAssistant'].includes(f.id)) {
                  initialTiers[f.id] = ['pro', 'enterprise'];
                } else {
                  initialTiers[f.id] = ['freeTrial', 'free', 'pro', 'enterprise'];
                }
              });

              await setDoc(adminDoc, {
                features: initialFeatures,
                featureTiers: initialTiers,
                featureExpiryDays: initialExpiry,
                planLimits: {
                  freeTrial: { docsPerMonth: 5 },
                  free: { docsPerMonth: 3 },
                  pro: { docsPerMonth: 50 }
                },
                updatedAt: new Date()
              });
            }
          }
        } catch (error) {
          console.error("Initialization error:", error);
          if (isCurrent()) setInitializationError('Your account could not be loaded. Check your connection and try again. If this continues, ask the administrator to check your account permissions.');
        }
      } else {
        setProfile(null);
        clearProfileLoadedEvent();
      }
      if (isCurrent()) setLoading(false);
    });

    return () => {
      active = false;
      authRevision++;
      unsubscribe();
      if (unsubscribeSnapshot) unsubscribeSnapshot();
    };
  }, []);

  if (isRemix) {
    return (
      <GateScreen
        icon={AlertCircle}
        tone="danger"
        eyebrow="Unauthorized copy"
        title="This copy isn't authorized"
        actions={
          <Button
            variant="outline"
            onClick={() => window.location.href = 'https://ais-pre-sxtb2z2d7q326b3mv3hns7-795029610763.asia-southeast1.run.app'}
            className="h-11 rounded-lg font-semibold"
          >
            Go to the official app
          </Button>
        }
      >
        ProEase Career Advisor only runs from its official address. Copies and remixes of this workspace are not permitted.
      </GateScreen>
    );
  }

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="flex min-h-dvh w-full flex-col items-center justify-center gap-5 bg-background">
        <CareerAdvisorLogo className="h-12 w-12" />
        <Loader2 className="h-5 w-5 animate-spin text-evergreen-600" />
        <span className="sr-only">Loading your workspace</span>
      </div>
    );
  }

  if (!user) {
    return <SignInScreen isSigningIn={isSigningIn} error={signInError} onSignIn={async () => {
      setSignInError('');
      setIsSigningIn(true);
      try {
        const result = await signInWithGoogle();
        // null means the page is moving to Google's full-page sign-in; keep the spinner.
        if (!result) return;
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (!isSilentSignInCode(code)) setSignInError(describeSignInError(code, window.location.hostname));
      } finally {
        setIsSigningIn(false);
      }
    }} />;
  }

  if (initializationError) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-card">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600"><AlertCircle className="h-6 w-6" /></span>
          <h1 className="font-display text-2xl text-slate-900">Unable to load your account</h1>
          <p role="alert" className="text-sm leading-relaxed text-slate-600">{initializationError}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button className="h-10 px-5" onClick={() => window.location.reload()}>Try again</Button>
            <Button className="h-10 px-5" variant="outline" onClick={logout}>Sign out</Button>
          </div>
          <ProEaseLabsMark compact className="pt-2" />
        </div>
      </main>
    );
  }

  if (isNewUser) {
    const handleStartTrial = async () => {
      if (!user) return;
      setGateError('');
      setLoading(true);
      try {
        const userDoc = doc(db, 'users', user.uid);
        const configSnap = await getDoc(doc(db, 'admin_config', 'global'));
        const config = configSnap.data() as AdminConfig;
        const trialDays = Number(config?.featureExpiryDays?.freeTrial ?? 7);
        const expiryDate = trialDays > 0 ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null;
        const email = user.email?.toLowerCase().trim() || '';
        const superAdmin = 'arvin8786@gmail.com';
        const isSuper = email === superAdmin;

        const coreIdentity = {
          uid: user.uid,
          email: user.email || '',
          plan: 'freeTrial',
          subscriptionExpiry: expiryDate,
          isAdmin: isSuper,
          role: isSuper ? 'owner' : 'user',
          createdAt: new Date(),
          updatedAt: new Date()
        };
        
        await setDoc(userDoc, coreIdentity);
        const localData = getLocalProfile(user.uid);
        
        const initializedProfile = mergeUserProfile(localData, coreIdentity, user);
        setProfile(initializedProfile);
        dispatchProfileLoadedEvent(initializedProfile, 'init');
        setIsNewUser(false);
      } catch (error) {
        console.error("Error starting trial:", error);
        setGateError('We could not start your free trial. Check your connection and try again. If it keeps failing, ask the administrator to check your account permissions.');
      } finally {
        setLoading(false);
      }
    };

    return (
      <GateScreen
        icon={CheckCircle2}
        eyebrow="Access approved"
        title="Welcome to ProEase"
        actions={
          <Button onClick={handleStartTrial} className="h-12 rounded-lg text-sm font-semibold">
            Start my free trial
          </Button>
        }
      >
        Your account has been approved. Start your free trial to open your career workspace.
        {gateError && <span role="alert" className="mt-4 block rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{gateError}</span>}
      </GateScreen>
    );
  }

  if (isBlocked) {
    return (
      <GateScreen
        icon={AlertCircle}
        tone="danger"
        eyebrow="Account blocked"
        title="Access is turned off"
        actions={
          <Button variant="outline" onClick={logout} className="h-11 rounded-lg font-semibold">
            Sign out
          </Button>
        }
      >
        The administrator has blocked the account <span className="font-semibold text-slate-900 break-all">{user.email}</span>. Contact them if you think this is a mistake.
      </GateScreen>
    );
  }

  if (!isWhitelisted) {
    const handleRequestAccess = async () => {
      if (!user.email) {
        setGateError('Your Google account has no email address, so access cannot be requested. Sign in with a different account.');
        return;
      }
      setGateError('');
      try {
        await setDoc(doc(db, 'access_requests', user.email.toLowerCase().trim()), {
          id: user.uid,
          email: user.email.toLowerCase().trim(),
          requestedAt: new Date(),
          status: 'pending'
        });
        setHasRequested(true);
      } catch (error) {
        console.error("Request access error:", error);
        setGateError('We could not send your request. Check your connection and try again.');
      }
    };

    return (
      <GateScreen
        icon={ShieldCheck}
        eyebrow={hasRequested ? 'Request sent' : 'Invitation only'}
        title={hasRequested ? 'Your request is with us' : 'Request access'}
        actions={
          <>
            {!hasRequested && (
              <Button onClick={handleRequestAccess} className="h-12 rounded-lg text-sm font-semibold">
                Request access
              </Button>
            )}
            <Button variant="outline" onClick={logout} className="h-11 rounded-lg font-semibold">
              {hasRequested ? 'Sign out' : 'Use another account'}
            </Button>
          </>
        }
      >
        {hasRequested
          ? 'The administrator will review your request. You can sign in again once it is approved.'
          : <>This workspace is open to invited members. Request access for <span className="font-semibold text-slate-900 break-all">{user.email}</span> to continue.</>}
        {gateError && <span role="alert" className="mt-4 block rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{gateError}</span>}
      </GateScreen>
    );
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'overview': return <Overview profile={profile} setActiveTab={setActiveTab} />;
      case 'documents': return <DocumentEditor profile={profile} />;
      case 'career': return <CareerVault profile={profile} setActiveTab={setActiveTab} />;
      case 'profile': return <ProfileEditor profile={profile} />;
      case 'interview': return <InterviewPrep profile={profile} />;
      case 'admin': return <AdminPanel profile={profile} />;
      default: return <Overview profile={profile} setActiveTab={setActiveTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col transition-colors duration-300">
      <Navbar 
        user={user} 
        profile={profile}
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        onLogout={logout} 
      />
      
      <main className={cn("flex-1 w-full max-w-7xl mx-auto p-4 md:p-8", activeTab === 'documents' && "max-w-none px-4 md:px-6")}>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {renderContent()}
          </motion.div>
        </AnimatePresence>
      </main>

      <AppFooter />

      <AIAssistant profile={profile} activeTab={activeTab} setActiveTab={setActiveTab} />
      
      <ScheduleMonitor profile={profile} />
    </div>
  );
}
