/**
 * Remembering form answers between forms. Answers that are not part of a
 * resume (IC number, notice period, expected salary, race, religion...) are
 * kept on the profile under `formAnswers`, so the next form fills them too.
 */
import { ANSWER_KEYS, type ProfileFieldKey } from './formFieldMatching';
import { updateLocalProfileField } from './profileStorage';

const ANSWER_SET = new Set<ProfileFieldKey>(ANSWER_KEYS);

/**
 * Picks the answers worth keeping from what the person typed or corrected on
 * a form: only form-answer keys, only non-empty text that differs from what
 * the profile already holds.
 */
export function answersToRemember(
  edited: Array<{ key?: string; value?: string }>,
  saved: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of edited) {
    const key = e.key as ProfileFieldKey | undefined;
    const value = (e.value || '').replace(/\s+/g, ' ').trim();
    if (!key || !ANSWER_SET.has(key) || !value || value.length > 200) continue;
    if ((saved?.[key] || '').trim() === value) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Saves answers to the profile on this device straight away, and to the
 * account when the cloud copy accepts it.
 */
export async function saveFormAnswers(profile: { uid?: string; formAnswers?: Record<string, string> } | null | undefined, answers: Record<string, string>) {
  if (!profile?.uid || !Object.keys(answers).length) return null;
  const merged = { ...(profile.formAnswers || {}), ...answers };
  return updateLocalProfileField(profile.uid, { formAnswers: merged, updatedAt: new Date() } as any);
}
