import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ANSWER_KEYS, PROFILE_FIELD_LABELS, YES_NO_KEYS, type ProfileFieldKey } from '@/lib/formFieldMatching';

/** Profile details that are plain text and safe to save as typed. */
const PROFILE_TEXT_KEYS: ProfileFieldKey[] = ['phone', 'address', 'nationality'];

/** The blanks worth asking about once: saved answers and a few plain profile details. */
export function askableGaps(keys: string[]): ProfileFieldKey[] {
  const allowed = new Set<string>([...ANSWER_KEYS, ...PROFILE_TEXT_KEYS]);
  return [...new Set(keys)].filter(k => allowed.has(k)) as ProfileFieldKey[];
}

/** Splits typed answers into saved form answers and profile details. */
export function splitAnswers(answers: Record<string, string>) {
  const formAnswers: Record<string, string> = {};
  const profileFields: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (!v.trim()) continue;
    if ((ANSWER_KEYS as string[]).includes(k)) formAnswers[k] = v.trim();
    else if ((PROFILE_TEXT_KEYS as string[]).includes(k)) profileFields[k] = v.trim();
  }
  return { formAnswers, profileFields };
}

interface Props {
  keys: ProfileFieldKey[];
  onSave: (answers: Record<string, string>) => void;
  busy?: boolean;
  /** Light for the white Documents page, dark for the editor's dark sidebar. */
  tone?: 'light' | 'dark';
}

/** Asks once for details a form wants that the profile doesn't have, and saves them for every later form. */
export function FormAnswersPrompt({ keys, onSave, busy, tone = 'dark' }: Props) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  if (!keys.length) return null;
  const light = tone === 'light';
  const field = light
    ? 'h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900'
    : 'h-9 rounded-md border border-white/20 bg-slate-950 px-2 text-sm text-white';
  return (
    <div className={light ? 'space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3' : 'space-y-3 rounded-3xl border border-amber-400/30 bg-amber-950/30 p-4'} data-testid="form-gaps">
      <p className={light ? 'text-xs font-semibold text-amber-900' : 'text-xs font-semibold text-amber-200'}>This form asks for details your profile doesn't have yet.</p>
      <p className={light ? 'text-[11px] text-slate-600' : 'text-[11px] text-white/70'}>Answer them once and I'll fill them here and on your next forms.</p>
      <div className="space-y-2">
        {keys.map(key => (
          <label key={key} className={light ? 'flex flex-col gap-1 text-[11px] text-slate-700' : 'flex flex-col gap-1 text-[11px] text-white/80'}>
            {PROFILE_FIELD_LABELS[key]}
            {YES_NO_KEYS.includes(key) ? (
              <select className={field} value={typed[key] || ''} onChange={e => setTyped(t => ({ ...t, [key]: e.target.value }))}>
                <option value="">Choose</option><option>Yes</option><option>No</option>
              </select>
            ) : (
              <input className={field} value={typed[key] || ''} onChange={e => setTyped(t => ({ ...t, [key]: e.target.value }))} />
            )}
          </label>
        ))}
      </div>
      <Button
        size="sm"
        className="w-full bg-amber-500 text-slate-950 hover:bg-amber-400"
        disabled={busy || !Object.values(typed).some(v => v.trim())}
        onClick={() => { onSave(typed); setTyped({}); }}
      >
        Save answers and fill
      </Button>
    </div>
  );
}
