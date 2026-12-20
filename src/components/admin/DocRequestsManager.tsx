import React, { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  orderBy, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { DocumentRequest, AdminConfig } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  FileText, 
  CheckCircle2, 
  Clock, 
  XCircle, 
  Search, 
  Sparkles, 
  Loader2, 
  Eye, 
  Trash2, 
  AlertCircle,
  ExternalLink,
  Filter
} from 'lucide-react';
import { 
  approveAndGenerateOfficialDoc, 
  rejectDocumentRequest
} from '@/lib/documentRequests';
import { describeRequestStatus, getLabsPortalUrl, requestReference, LABS_NAME } from '@/lib/labs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';

interface DocRequestsManagerProps {
  adminEmail: string;
  adminConfig: AdminConfig | null;
}

export function DocRequestsManager({ adminEmail, adminConfig }: DocRequestsManagerProps) {
  const labsUrl = getLabsPortalUrl(adminConfig);
  const [requests, setRequests] = useState<DocumentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Action states
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [inspectRequest, setInspectRequest] = useState<DocumentRequest | null>(null);
  const [rejectingRequest, setRejectingRequest] = useState<DocumentRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Real-time listener for document requests
  useEffect(() => {
    const q = query(collection(db, 'document_requests'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(q, (snapshot) => {
      const list: DocumentRequest[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          ...data
        } as DocumentRequest);
      });
      setRequests(list);
      setLoading(false);
    }, (err) => {
      console.error("Failed to load document requests:", err);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  const handleApprove = async (req: DocumentRequest) => {
    setProcessingId(req.id);
    try {
      const res = await approveAndGenerateOfficialDoc(req, adminEmail);
      if (res.success) {
        alert(`Document request approved! The official document has been unlocked for ${req.userEmail} to view, edit, and download.`);
      } else {
        alert(`Approval warning: ${res.error}`);
      }
    } catch (err: any) {
      console.error("Approve error:", err);
      alert(`Approval failed: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectingRequest) return;
    setProcessingId(rejectingRequest.id);
    try {
      await rejectDocumentRequest(rejectingRequest.id, rejectReason || "This request could not be approved.", adminEmail);
      setRejectingRequest(null);
      setRejectReason('');
    } catch (err: any) {
      console.error("Reject error:", err);
      alert(`Reject failed: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = async (requestId: string) => {
    if (!confirm("Are you sure you want to delete this document request?")) return;
    try {
      await deleteDoc(doc(db, 'document_requests', requestId));
    } catch (err) {
      console.error("Failed to delete request:", err);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (filter === 'pending' && r.status !== 'pending_approval') return false;
    if (filter === 'approved' && r.status !== 'approved') return false;
    if (filter === 'rejected' && r.status !== 'rejected') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchEmail = r.userEmail?.toLowerCase().includes(q);
      const matchName = r.userName?.toLowerCase().includes(q);
      const matchTxn = r.transactionId?.toLowerCase().includes(q);
      const matchTitle = r.title?.toLowerCase().includes(q);
      return matchEmail || matchName || matchTxn || matchTitle;
    }
    return true;
  });

  const pendingCount = requests.filter(r => r.status === 'pending_approval').length;

  return (
    <div className="space-y-8">
      {/* Top Banner & Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-6 rounded-3xl border border-border shadow-sm">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">Document requests and approvals</h2>
            {pendingCount > 0 && (
              <Badge className="bg-amber-600 text-white font-bold px-2.5 py-0.5 animate-pulse">
                {pendingCount} Pending
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Review drafts and release approved documents. Quotes and payments for this work are handled in {LABS_NAME}
            {labsUrl ? (
              <>
                {' '}(<a href={labsUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline-offset-4 hover:underline">open {LABS_NAME}</a>)
              </>
            ) : null}
            , not in this app.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs px-3 py-1.5 font-bold border-border">
            Total Requests: {requests.length}
          </Badge>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 bg-muted/40 p-1.5 rounded-2xl border border-border w-full sm:w-auto">
          <Button
            size="sm"
            variant={filter === 'pending' ? 'default' : 'ghost'}
            onClick={() => setFilter('pending')}
            className="rounded-xl text-xs font-bold h-8"
          >
            Pending ({requests.filter(r => r.status === 'pending_approval').length})
          </Button>
          <Button
            size="sm"
            variant={filter === 'approved' ? 'default' : 'ghost'}
            onClick={() => setFilter('approved')}
            className="rounded-xl text-xs font-bold h-8"
          >
            Approved ({requests.filter(r => r.status === 'approved').length})
          </Button>
          <Button
            size="sm"
            variant={filter === 'rejected' ? 'default' : 'ghost'}
            onClick={() => setFilter('rejected')}
            className="rounded-xl text-xs font-bold h-8"
          >
            Rejected ({requests.filter(r => r.status === 'rejected').length})
          </Button>
          <Button
            size="sm"
            variant={filter === 'all' ? 'default' : 'ghost'}
            onClick={() => setFilter('all')}
            className="rounded-xl text-xs font-bold h-8"
          >
            All ({requests.length})
          </Button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
          <Input 
            placeholder="Search name, email or reference"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 rounded-xl text-xs h-9 border-border"
          />
        </div>
      </div>

      {/* Requests List */}
      {loading ? (
        <div className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm font-semibold">Loading document requests...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <Card className="rounded-3xl p-12 text-center border-border bg-card">
          <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-3 text-muted-foreground">
            <FileText className="h-6 w-6" />
          </div>
          <h3 className="font-bold text-foreground">No document requests found</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {filter === 'pending' 
              ? "All requests have been reviewed or no pending requests are queued."
              : "No requests match the selected filters."}
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => (
            <Card key={req.id} className="rounded-2xl border-border bg-card shadow-sm overflow-hidden hover:border-primary/40 transition-colors">
              <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Left details */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-foreground text-sm">{req.title}</span>
                    <Badge variant="outline" className="capitalize text-[10px] font-semibold">
                      {req.docType.replace('_', ' ')}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                      {requestReference(req)}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <div>
                      User: <span className="font-semibold text-foreground">{req.userName}</span> ({req.userEmail})
                    </div>
                    <div>
                      Date: <span className="font-mono">{req.createdAt?.toDate ? req.createdAt.toDate().toLocaleString() : new Date(req.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {/* Status & Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const status = describeRequestStatus(req);
                    return (
                      <Badge
                        className={
                          status.tone === 'approved'
                            ? 'bg-emerald-600 text-white font-bold'
                            : status.tone === 'rejected'
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-600 text-white'
                        }
                      >
                        {status.label}
                      </Badge>
                    );
                  })()}

                  {/* Inspect Draft */}
                  <Button 
                    size="sm" 
                    variant="outline"
                    onClick={() => setInspectRequest(req)}
                    className="rounded-xl h-9 text-xs font-bold border-border"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    Inspect Draft
                  </Button>

                  {/* Actions for Pending */}
                  {req.status === 'pending_approval' && (
                    <>
                      {/* Approve and release */}
                      <Button
                        size="sm"
                        disabled={processingId === req.id}
                        onClick={() => handleApprove(req)}
                        className="rounded-xl h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                      >
                        {processingId === req.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 mr-1" />
                        )}
                        Approve and release
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={processingId === req.id}
                        onClick={() => setRejectingRequest(req)}
                        className="rounded-xl h-9 text-xs font-bold text-rose-600 border-rose-200 hover:bg-rose-50"
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />
                        Reject
                      </Button>
                    </>
                  )}

                  {/* Delete Request */}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(req.id)}
                    className="h-9 w-9 p-0 rounded-xl text-muted-foreground hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Inspect Draft Modal */}
      {inspectRequest && (
        <Dialog open={!!inspectRequest} onOpenChange={() => setInspectRequest(null)}>
          <DialogContent className="max-w-2xl rounded-3xl p-6 bg-card border-border max-h-[85vh] flex flex-col">
            <DialogHeader>
              <div className="flex items-center justify-between">
                <Badge variant="outline" className="font-mono">{requestReference(inspectRequest)}</Badge>
                <Badge variant="outline" className="font-semibold">{describeRequestStatus(inspectRequest).label}</Badge>
              </div>
              <DialogTitle className="text-xl font-bold">{inspectRequest.title}</DialogTitle>
              <DialogDescription className="text-xs">
                Draft content requested by {inspectRequest.userName} ({inspectRequest.userEmail}).
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto my-4 p-4 rounded-xl bg-muted/40 border border-border text-xs font-mono whitespace-pre-wrap leading-relaxed">
              {inspectRequest.finalContent || inspectRequest.draftContent || "No draft content provided."}
            </div>

            <DialogFooter className="gap-2 flex-wrap sm:justify-end">
              <Button variant="outline" onClick={() => setInspectRequest(null)} className="rounded-xl font-bold">
                Close
              </Button>
              {inspectRequest.status === 'pending_approval' && (
                <>
                  <Button 
                    onClick={() => {
                      const req = inspectRequest;
                      setInspectRequest(null);
                      handleApprove(req);
                    }}
                    className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Sparkles className="h-4 w-4 mr-1.5" />
                    Approve and release
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Reject Modal */}
      {rejectingRequest && (
        <Dialog open={!!rejectingRequest} onOpenChange={() => setRejectingRequest(null)}>
          <DialogContent className="max-w-md rounded-3xl p-6 bg-card border-border">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold text-rose-600">Reject document request</DialogTitle>
              <DialogDescription className="text-xs">
                Provide a reason for rejecting the request for {rejectingRequest.title}.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 my-3">
              <Label className="text-xs font-bold">Rejection reason</Label>
              <Input 
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Details missing from the profile"
                className="rounded-xl text-xs"
              />
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setRejectingRequest(null)} className="rounded-xl font-bold">
                Cancel
              </Button>
              <Button 
                variant="destructive" 
                onClick={handleRejectConfirm}
                disabled={processingId === rejectingRequest.id}
                className="rounded-xl font-bold"
              >
                {processingId === rejectingRequest.id ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                Confirm Rejection
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
