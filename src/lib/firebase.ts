import { initializeApp, getApps } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from "firebase/auth";
import { shouldFallBackToRedirect } from "./signInErrors";
import { getFirestore } from "firebase/firestore";

import firebaseConfig from "../../firebase-applet-config.json";

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);
export const db = getFirestore(app, (firebaseConfig as any).firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/gmail.readonly');

const rememberAccessToken = (result: Parameters<typeof GoogleAuthProvider.credentialFromResult>[0]) => {
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    sessionStorage.setItem('googleAccessToken', credential.accessToken);
  }
  return credential;
};

/**
 * Signs in with a popup. Where popups cannot work (blocked, or phone and
 * in-app browsers) it moves to a full-page redirect and returns null; the
 * result is then picked up by completeRedirectSignIn() when the page reloads.
 */
export const signInWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = rememberAccessToken(result);
    return Object.assign(result, {
      credential,
      accessToken: credential?.accessToken || null
    });
  } catch (error) {
    if (shouldFallBackToRedirect((error as { code?: string }).code)) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw error;
  }
};

/** Call once on load: finishes a redirect sign-in and reports its error, if any. */
export const completeRedirectSignIn = async () => {
  const result = await getRedirectResult(auth);
  if (result) rememberAccessToken(result);
  return result;
};

export const logout = async () => {
  sessionStorage.removeItem('googleAccessToken');
  return signOut(auth);
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
