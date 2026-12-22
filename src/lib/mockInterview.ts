/** Rules for the mock interview: question plan, silence nudges and voice choice. */

export type InterviewTurn = { role: 'interviewer' | 'candidate'; text: string };

export const MAX_QUESTIONS = 8;
/** Seconds of silence before the first nudge; later nudges wait longer. */
export const NUDGE_AFTER_MS = [30000, 45000];
export const MAX_NUDGES = NUDGE_AFTER_MS.length;

export function countAnswers(history: InterviewTurn[]): number {
  return history.filter(t => t.role === 'candidate').length;
}

/** True once the candidate has answered enough questions for the interview to wrap up. */
export function isInterviewComplete(history: InterviewTurn[], max = MAX_QUESTIONS): boolean {
  return countAnswers(history) >= max;
}

/** The kind of question to ask next, so a session mixes opening, role and behavioural questions. */
export function questionFocus(answers: number, max = MAX_QUESTIONS): string {
  if (answers === 0) return 'a warm welcome, then ONE opening question: ask them to walk you through their background and why they want this role';
  if (answers >= max) return 'close the interview: thank them, say one thing they did well, and tell them the interview is complete. Ask NO further question';
  if (answers === max - 1) return 'the final question: ask whether they have any questions for you, or what they would want you to remember about them';
  const plan = [
    'a role-specific question about a skill or tool from their profile or the target role',
    'a behavioural question (use the STAR method) about a challenge they solved',
    'a question about teamwork or handling conflict',
    'a situational question: what would they do in a realistic scenario for this role',
    'a question about a measurable result they achieved',
    'a question about handling pressure, deadlines or mistakes',
  ];
  return `${plan[(answers - 1) % plan.length]}, unless their last answer deserves a short follow-up on something specific they said`;
}

/** Instructions added to the interviewer prompt for the current turn. */
export function buildTurnInstructions(history: InterviewTurn[], isNudge: boolean, max = MAX_QUESTIONS): string {
  const answers = countAnswers(history);
  const asked = history.filter(t => t.role === 'interviewer').map(t => t.text.replace(/\s+/g, ' ').slice(0, 140));
  if (isNudge) {
    return 'The candidate has been silent for a while. Do NOT ask a new question. Check in briefly (one or two sentences) and offer to rephrase the current question or give a small hint.';
  }
  return [
    `This is question ${Math.min(answers + 1, max)} of ${max}.`,
    `For this turn: ${questionFocus(answers, max)}.`,
    'Ask exactly ONE question (except when closing). React to their last answer in one short sentence first.',
    asked.length ? `Do NOT repeat or rephrase any question already asked:\n- ${asked.join('\n- ')}` : '',
    'Reply with plain spoken text only: no markdown, no lists, no stage directions, under 60 words.',
  ].filter(Boolean).join('\n');
}

/** Whether the interviewer should check in on a silent candidate. */
export function shouldNudge(opts: { elapsedMs: number; nudgesSoFar: number; busy: boolean; typing: boolean; complete: boolean }): boolean {
  if (opts.busy || opts.typing || opts.complete || opts.nudgesSoFar >= MAX_NUDGES) return false;
  return opts.elapsedMs >= NUDGE_AFTER_MS[opts.nudgesSoFar];
}

/** Picks a natural English voice, preferring the user's own language region. */
export function pickVoice<T extends { lang: string; name: string; localService?: boolean }>(voices: T[], preferredLang = 'en-US'): T | undefined {
  const en = voices.filter(v => /^en/i.test(v.lang));
  const score = (v: T) =>
    (v.lang.toLowerCase() === preferredLang.toLowerCase() ? 4 : 0) +
    (/natural|neural|google|samantha|aria|jenny|daniel|siri/i.test(v.name) ? 3 : 0) +
    (v.localService ? 0 : 1);
  return [...en].sort((a, b) => score(b) - score(a))[0];
}

/** Strips markdown and stage directions so the voice reads clean sentences. */
export function cleanForSpeech(text: string): string {
  return (text || '')
    .replace(/\*\*?([^*]+)\*\*?/g, '$1')
    .replace(/[_`#>]+/g, '')
    .replace(/\[[^\]]*\]|\([^)]*(smiles|pauses|laughs|nods)[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
