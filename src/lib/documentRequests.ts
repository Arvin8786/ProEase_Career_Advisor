import { db } from './firebase';
import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  deleteDoc
} from 'firebase/firestore';
import { DocumentRequest, UserProfile } from '@/types';
import { saveGeneratedDoc } from './documentStorage';
import { 
  generateResume, 
  generateTailoredResume,
  generateCoverLetter, 
  generateResignationLetter 
} from '@/services/gemini';
import { cleanDocumentAsterisks } from './limits';

export function generateRequestReference(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `REQ-${dateStr}-${randomSuffix}`;
}

/**
 * Creates a new Document Request with a unique reference and locked draft.
 * Quotes and payments are handled in ProEase Labs, so no price or payment
 * fields are stored here.
 */
export async function createDocumentRequest({
  userId,
  userEmail,
  userName,
  docType,
  title,
  draftContent,
  params
}: {
  userId: string;
  userEmail: string;
  userName: string;
  docType: 'resume' | 'cover_letter' | 'tailored_resume' | 'resignation';
  title: string;
  draftContent: string;
  params?: any;
}): Promise<DocumentRequest> {
  const reqRef = doc(collection(db, 'document_requests'));
  const transactionId = generateRequestReference();

  const newRequest: DocumentRequest = {
    id: reqRef.id,
    transactionId,
    userId,
    userEmail,
    userName: userName || userEmail.split('@')[0],
    docType,
    title,
    status: 'pending_approval',
    draftContent,
    params: params || {},
    createdAt: new Date(),
    updatedAt: new Date()
  };

  await setDoc(reqRef, {
    ...newRequest,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return newRequest;
}

/**
 * Admin action: approves a request and releases the official document.
 * Any quote or payment for the work is handled in ProEase Labs beforehand.
 */
export async function approveAndGenerateOfficialDoc(
  request: DocumentRequest,
  adminEmail: string,
  profileData?: UserProfile | null
): Promise<{ success: boolean; docId?: string; error?: string }> {
  try {
    // Preserve the exact approved draft content without ripping off AI API quota
    let finalContent = cleanDocumentAsterisks(request.draftContent || '');

    // Fallback: If draftContent was somehow empty, only then generate fallback content
    if (!finalContent && profileData) {
      try {
        const p = request.params || {};
        if (request.docType === 'tailored_resume') {
          const targetRole = p.tailoredJobTitle || p.futureJobTitle || p.position || 'Target Position';
          const generated = await generateTailoredResume(profileData, targetRole, p.tailoredCompany, p.tailoredJobDesc);
          if (generated) finalContent = cleanDocumentAsterisks(generated);
        } else if (request.docType === 'resume') {
          const targetRole = p.futureJobTitle || p.position || p.jobTitle;
          const generated = await generateResume(profileData, targetRole);
          if (generated) finalContent = cleanDocumentAsterisks(generated);
        } else if (request.docType === 'cover_letter') {
          const generated = await generateCoverLetter(profileData, p.clCompany || '', p.clJobTitle || '', p.documentDate);
          if (generated) finalContent = cleanDocumentAsterisks(generated);
        } else if (request.docType === 'resignation') {
          const generated = await generateResignationLetter(
            profileData, 
            p.resignCompany || '', 
            p.noticePeriod || '1 month', 
            p.resignReason || '',
            p.documentDate
          );
          if (generated) finalContent = cleanDocumentAsterisks(generated);
        }
      } catch (apiErr) {
        console.warn("Fallback generation encountered error:", apiErr);
      }
    }

    // Save official unlocked document into user's repository
    const savedDocId = await saveGeneratedDoc(
      request.userId,
      {
        type: request.docType,
        title: request.title,
        content: finalContent,
        params: {
          ...request.params,
          transactionId: request.transactionId,
          approvedBy: adminEmail,
          requestId: request.id
        }
      }
    );

    // Update document request in Firestore
    const reqRef = doc(db, 'document_requests', request.id);
    await updateDoc(reqRef, {
      status: 'approved',
      finalContent,
      approvedAt: serverTimestamp(),
      approvedBy: adminEmail,
      updatedAt: serverTimestamp()
    });

    return { success: true, docId: savedDocId || request.id };
  } catch (err: any) {
    console.error("Error approving document request:", err);
    return { success: false, error: err.message || "Failed to approve and render document" };
  }
}

/**
 * Admin action: Rejects a document request with reason.
 */
export async function rejectDocumentRequest(
  requestId: string,
  reason: string,
  adminEmail: string
): Promise<void> {
  const reqRef = doc(db, 'document_requests', requestId);
  await updateDoc(reqRef, {
    status: 'rejected',
    rejectedReason: reason,
    approvedBy: adminEmail,
    updatedAt: serverTimestamp()
  });
}
