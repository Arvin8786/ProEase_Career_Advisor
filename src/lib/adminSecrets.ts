import { deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';

/**
 * Older versions kept the Gemini key in admin_config/global, which every
 * signed-in user can read. The key belongs in api_keys, which only admins can
 * read and which the server already checks.
 */
export const PRIVATE_KEY_DOC = { collection: 'api_keys', id: 'primary' } as const;

export function hasExposedAiKey(config: unknown): boolean {
  if (!config || typeof config !== 'object') return false;
  const value = (config as Record<string, unknown>).geminiApiKey;
  return typeof value === 'string' && value.trim().length > 0;
}

/** Copies the key into api_keys/primary, then removes it from admin_config/global. */
export async function moveAiKeyToPrivateStore(db: Firestore): Promise<'moved' | 'nothing_to_move'> {
  const configRef = doc(db, 'admin_config', 'global');
  const snap = await getDoc(configRef);
  const data = snap.data();
  if (!hasExposedAiKey(data)) return 'nothing_to_move';
  const key = String((data as Record<string, unknown>).geminiApiKey).trim();

  await setDoc(
    doc(db, PRIVATE_KEY_DOC.collection, PRIVATE_KEY_DOC.id),
    { key, label: 'Primary Gemini key', movedAt: serverTimestamp() },
    { merge: true }
  );
  await updateDoc(configRef, { geminiApiKey: deleteField(), updatedAt: serverTimestamp() });
  return 'moved';
}
