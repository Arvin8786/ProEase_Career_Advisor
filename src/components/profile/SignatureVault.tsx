import React, { useState } from 'react';
import { UserProfile, UserActivity } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { 
  PenTool, 
  Upload, 
  Trash2, 
  Sparkles,
  Download,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { updateLocalProfileField } from '@/lib/profileStorage';
import { SignatureManager } from '@/components/workspace/SignatureManager';

interface SignatureVaultProps {
  profile: UserProfile | null;
}

export function SignatureVault({ profile }: SignatureVaultProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  if (!profile) return null;

  const handleSaveSignature = async (signatureData: string) => {
    if (!signatureData) return;

    await updateLocalProfileField(profile.uid, {
      signatureURL: signatureData,
      activities: [
        {
          id: Math.random().toString(36).substring(2, 9),
          type: 'signature',
          action: profile.signatureURL ? 'replaced' : 'added',
          detail: `${profile.signatureURL ? 'Replaced' : 'Added'} digital signature with background removal`,
          timestamp: new Date()
        } as UserActivity,
        ...(profile.activities || [])
      ].slice(0, 50),
      updatedAt: new Date()
    });
    if (profile) {
      profile.signatureURL = signatureData;
    }
  };

  const handleDeleteSignature = async () => {
    if (window.confirm("Are you sure you want to remove your stored signature?")) {
      await updateLocalProfileField(profile.uid, {
        signatureURL: null,
        activities: [
          {
            id: Math.random().toString(36).substring(2, 9),
            type: 'signature',
            action: 'deleted',
            detail: "Removed digital signature from vault",
            timestamp: new Date()
          } as UserActivity,
          ...(profile.activities || [])
        ].slice(0, 50),
        updatedAt: new Date()
      });
      if (profile) {
        profile.signatureURL = null;
      }
    }
  };

  const handleDownload = () => {
    if (!profile.signatureURL) return;
    const a = document.createElement('a');
    a.href = profile.signatureURL;
    a.download = `signature_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <PenTool className="h-5 w-5 text-primary" />
            Signature Vault
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage your digital signature with transparent background removal for document signing.
          </p>
        </div>
        <div className="flex gap-2">
          <Button 
            onClick={() => setIsModalOpen(true)}
            className="rounded-xl font-bold h-10 px-4 text-xs bg-primary hover:bg-primary/90 text-white shadow-md gap-2"
          >
            {profile.signatureURL ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                Update Signature
              </>
            ) : (
              <>
                <PenTool className="h-3.5 w-3.5" />
                Add Signature
              </>
            )}
          </Button>
        </div>
      </div>

      {profile.signatureURL ? (
        <Card className="group relative overflow-hidden rounded-3xl border-slate-200 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900">
          <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-6">
              {/* Checkered preview box */}
              <div 
                className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700 w-52 h-28 flex items-center justify-center shadow-inner"
                style={{
                  backgroundImage: 'linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)',
                  backgroundSize: '12px 12px',
                  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px'
                }}
              >
                <img 
                  src={profile.signatureURL} 
                  alt="Primary Signature" 
                  className="max-w-full max-h-full object-contain filter drop-shadow-sm" 
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900 dark:text-white">Active Primary Signature</h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Ready
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Transparent background enabled. Ready for 1-click insertion on any document.
                </p>
                <p className="text-[11px] text-slate-400 font-mono">
                  Saved {profile.updatedAt ? new Date(profile.updatedAt).toLocaleDateString() : 'recently'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleDownload}
                className="rounded-xl h-9 text-xs font-bold gap-1.5"
                title="Download transparent PNG"
              >
                <Download className="h-3.5 w-3.5" /> Download PNG
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                className="rounded-xl h-9 text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 gap-1.5"
                onClick={handleDeleteSignature}
                title="Delete signature"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </div>
          </CardContent>
          <div className="absolute top-0 right-0 p-3">
            <Sparkles className="h-4 w-4 text-primary/30" />
          </div>
        </Card>
      ) : (
        <div 
          onClick={() => setIsModalOpen(true)}
          className="text-center py-12 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 cursor-pointer hover:border-primary/40 transition-colors space-y-3"
        >
          <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
            <PenTool className="h-6 w-6" />
          </div>
          <div>
            <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">No signature saved yet</p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Draw with your mouse/touch, or upload a photo of your signature written on paper. We will automatically remove the background and let you preview it before saving.
            </p>
          </div>
          <Button size="sm" className="rounded-xl font-bold text-xs h-9 px-4 gap-1.5">
            <PenTool className="h-3.5 w-3.5" /> Create Signature
          </Button>
        </div>
      )}

      {/* Signature Manager Modal with Live Preview and Background Removal */}
      <SignatureManager
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={async (sigData) => {
          await handleSaveSignature(sigData);
        }}
        savedSignature={profile.signatureURL}
        onSaveToProfile={async (sigData) => {
          await handleSaveSignature(sigData);
        }}
      />
    </div>
  );
}
