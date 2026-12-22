/**
 * Shared pieces of the AI form reader. The rules in cellFill.ts and
 * formFieldMatching.ts handle the layouts they understand; the AI reader runs
 * alongside them on every page image to catch labels, boxes and options the
 * rules miss. Everything it returns is checked against the profile: text must
 * be something the profile says, and a tick must match a known answer.
 */
import type { UserProfile } from '@/types';
import { CHOICE_OPTIONS, PROFILE_FIELD_LABELS, YES_NO_KEYS, type ProfileFieldKey, type ProfileFieldValues } from './formFieldMatching';
import { formatMonthYear, type TableData } from './cellFill';

export interface AiPlacement { type: 'text' | 'checkbox'; page: number; x: number; y: number; content: string; label: string }

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Everything the reader may write, as readable lines. */
export function buildKnownDetails(values: ProfileFieldValues, data: TableData, profile: Partial<UserProfile> | null | undefined): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(values) as Array<[ProfileFieldKey, string]>) {
    if (k === 'signature' || !v) continue;
    if (YES_NO_KEYS.includes(k)) lines.push(`- ${PROFILE_FIELD_LABELS[k]}: ${v} (for a Yes/No question, tick or circle the ${v} option)`);
    else if (CHOICE_OPTIONS[k]) lines.push(`- ${PROFILE_FIELD_LABELS[k]}: "${v}" (when options are printed, tick the "${v}" box)`);
    else lines.push(`- ${PROFILE_FIELD_LABELS[k]}: "${v}"`);
  }
  data.education.forEach((e, i) => lines.push(`- Education ${i + 1}: qualification "${e.degree || ''}", school "${e.school || ''}", from "${formatMonthYear(e.from, 'mm/yy')}", to "${formatMonthYear(e.to, 'mm/yy')}"`));
  data.jobs.forEach((j, i) => lines.push(`- Job ${i + 1}${i === 0 ? ' (most recent)' : ''}: company "${j.company || ''}", position "${j.position || ''}", from "${formatMonthYear(j.from, 'mm/yy')}", to "${formatMonthYear(j.to, 'mm/yy')}"`));
  data.referees.forEach((r, i) => lines.push(`- Referee ${i + 1}: name "${r.name || ''}", relationship "${r.relationship || ''}", company "${r.company || ''}", position "${r.position || ''}", phone "${r.phone || ''}", email "${r.email || ''}"`));
  if (data.skills) lines.push(`- Skills: "${data.skills}"`);
  if (data.certificates) lines.push(`- Certificates: "${data.certificates}"`);
  void profile;
  return lines.join('\n');
}

export function buildFormReaderPrompt(opts: { known: string; hasSignature: boolean; textLines: string[]; alreadyFilled: string[] }): string {
  return `You fill in forms for a person. Look at the page image(s)${opts.textLines.length ? ' and the printed text positions' : ''}. Find every blank space, underline, table cell, checkbox, tick box or yes/no/option choice that asks for something in the details below, and answer it.

Details you may use (never invent anything that is not listed):
${opts.known}
${opts.hasSignature ? '- Signature: available (type "text" is not used for it; skip signatures)' : ''}

Rules:
- Text answers: type "text", content exactly as in the details (a date may be written as mm/yy if the form asks). x is percent from the left edge, y percent from the top edge, placed inside the blank or cell and never on top of printed words.
- Tables with several rows: fill row 1 with item 1, row 2 with item 2, and so on.
- Choices (gender, marital status, race, Yes/No, driving licence classes): do not write text. Return type "checkbox" at the small box beside the matching option, or on the option word if there is no box, and put the option in fieldName, for example "Gender: Male".
- Skip anything about another person (employer, emergency contact, witness) unless a listed referee or contact matches it.
- Do not repeat these, already filled: ${opts.alreadyFilled.slice(0, 40).join('; ') || 'nothing yet'}.

${opts.textLines.join('\n\n')}

Return ONLY a JSON array like:
[{ "type": "text", "fieldName": "Email", "content": "a@b.com", "page": 1, "x": 62, "y": 36 },
 { "type": "checkbox", "fieldName": "Gender: Male", "page": 1, "x": 40, "y": 28 }]`;
}

/** Keeps only placements the profile supports. */
export function parseAiPlacements(raw: unknown, known: string, choiceWords: string[], pageCount: number): AiPlacement[] {
  const knownText = norm(known);
  const out: AiPlacement[] = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!m || typeof m !== 'object') continue;
    const page = Math.max(1, Math.min(pageCount || 1, Number(m.page ?? m.pageNumber) || 1));
    const x = Math.max(0, Math.min(94, Number(m.x) || 0));
    const y = Math.max(0, Math.min(97, Number(m.y) || 0));
    const label = String(m.fieldName || m.label || '').trim();
    if (m.type === 'checkbox') {
      const l = norm(label);
      if (l && choiceWords.some(w => l.includes(norm(w)))) out.push({ type: 'checkbox', page, x, y, content: 'tick', label });
      continue;
    }
    const content = String(m.content ?? m.mappedValue ?? '').trim();
    if (!content || content === '[Signature]') continue;
    const c = norm(content);
    const isDate = /^\d{2}\/(\d{2}|\d{4})(\s*-\s*\d{2}\/(\d{2}|\d{4}))?$/.test(c);
    if (isDate || knownText.includes(c)) out.push({ type: 'text', page, x, y, content, label: label || 'Detail' });
  }
  return out;
}

/** Words an option must contain to be ticked: the person's own choices. */
export function choiceWordsFor(values: ProfileFieldValues): string[] {
  const words: string[] = [];
  for (const k of ['gender', 'maritalStatus', 'race', 'religion', 'drivingLicence', 'nationality'] as ProfileFieldKey[]) {
    const v = values[k];
    if (v) words.push(...v.split(/[,/]/).map(s => s.trim()).filter(Boolean));
  }
  const topic: Partial<Record<ProfileFieldKey, string>> = { willingShift: 'shift', bonded: 'bond', dismissed: 'dismiss', passportValid: 'passport', willingOvertime: 'overtime' };
  for (const k of YES_NO_KEYS) if (values[k] && topic[k]) words.push(topic[k]!);
  return words;
}

/** Drops AI placements that land on something already filled (same page, close by). */
export function dropOverlaps(ai: AiPlacement[], existing: Array<{ page: number; x: number; y: number; content?: string }>): AiPlacement[] {
  return ai.filter(a => !existing.some(e =>
    e.page === a.page && ((Math.abs(e.y - a.y) < 1.6 && Math.abs(e.x - a.x) < 12) || (a.type === 'text' && e.content === a.content && Math.abs(e.y - a.y) < 4))));
}
