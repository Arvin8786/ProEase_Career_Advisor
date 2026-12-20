import type { Education, Experience, UploadedDocCategory, UserProfile } from '@/types';

/**
 * Recognises what an uploaded document is and pulls useful details out of
 * its text. Everything here works without AI, so it also runs when the AI
 * service is offline; the AI reader only adds to it.
 */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, mac: 3,
  apr: 4, april: 4, may: 5, mei: 5, jun: 6, june: 6, jul: 7, july: 7, julai: 7, aug: 8, august: 8, ogos: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11,
  dec: 12, december: 12, dis: 12, disember: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string | null {
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Finds dates written as 12 March 2026, March 12, 2026, 12/03/2026 or 2026-03-12 (day first, as in MY/SG). */
export function findDates(text: string): string[] {
  const found: string[] = [];
  const t = text || '';
  const monthNames = Object.keys(MONTHS).join('|');
  const patterns: Array<[RegExp, (m: RegExpExecArray) => string | null]> = [
    [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, m => validDate(+m[1], +m[2], +m[3])],
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})\\.?,?\\s+(\\d{4})\\b`, 'gi'), m => validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1])],
    [new RegExp(`\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'), m => validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2])],
    [/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g, m => validDate(+m[3], +m[2], +m[1])],
  ];
  const hits: Array<{ index: number; value: string }> = [];
  for (const [re, toDate] of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const v = toDate(m);
      if (v) hits.push({ index: m.index, value: v });
    }
  }
  hits.sort((a, b) => a.index - b.index).forEach(h => { if (!found.includes(h.value)) found.push(h.value); });
  return found;
}

const CATEGORY_SIGNALS: Array<{ category: UploadedDocCategory; title: string; patterns: RegExp[] }> = [
  { category: 'payslip', title: 'Payslip', patterns: [/\bpay ?slip\b/i, /\bsalary slip\b/i, /\bslip gaji\b/i, /\bnet (pay|salary)\b/i, /\bgross (pay|salary)\b/i, /\b(epf|kwsp|socso|perkeso|cpf)\b/i, /\bpay period\b/i] },
  { category: 'tax_ea_form', title: 'EA Form', patterns: [/\bborang ea\b/i, /\bEA form\b/i, /\bC\.?P\.? ?8A\b/i, /\bIR8A\b/i, /\bstatement of remuneration\b/i, /\blembaga hasil\b/i] },
  { category: 'resignation_acceptance', title: 'Resignation Acceptance', patterns: [/\bacceptance of (your )?resignation\b/i, /\baccept(ed)? your resignation\b/i, /\blast (working|day of) (day|employment)\b/i, /\bresignation\b/i] },
  { category: 'offer_letter', title: 'Offer Letter', patterns: [/\bletter of offer\b/i, /\boffer letter\b/i, /\boffer of employment\b/i, /\bpleased to offer\b/i, /\bwe are delighted to offer\b/i, /\btawaran\b/i] },
  { category: 'employment_contract', title: 'Employment Contract', patterns: [/\bemployment (contract|agreement)\b/i, /\bcontract of (employment|service)\b/i, /\bterms (and|&) conditions of employment\b/i, /\bservice agreement\b/i] },
  { category: 'education_cert', title: 'Certificate', patterns: [/\bcertificate\b/i, /\bdiploma\b/i, /\bbachelor\b/i, /\bmaster of\b/i, /\btranscript\b/i, /\bhas been awarded\b/i, /\bconferred\b/i, /\bsijil\b/i] },
];

const COMPANY_SUFFIX = /\b(sdn\.? ?bhd\.?|berhad|bhd\.?|pte\.? ?ltd\.?|ltd\.?|limited|llc|inc\.?|corporation|corp\.?|plc|gmbh|holdings|enterprise|group)(?![a-z])/i;

/** Picks the most likely company name: the first line that ends like a registered company name. */
export function findCompanyName(text: string): string {
  const lines = (text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const rawLine of lines.slice(0, 60)) {
    // Spreadsheet rows come as "Employer<TAB>Acme Sdn Bhd": use the cell that holds the name.
    const line = rawLine.includes('\t') ? (rawLine.split(/\t+/).map(c => c.trim()).find(c => COMPANY_SUFFIX.test(c)) || rawLine) : rawLine;
    if (line.length > 90) continue;
    const m = line.match(COMPANY_SUFFIX);
    if (!m) continue;
    // Keep the name up to and including the suffix, drop registration numbers after it.
    const end = (m.index || 0) + m[0].length;
    let name = line.slice(0, end);
    // "Nama Majikan: Tech Harbour Sdn. Bhd." keeps only the part after the label.
    const colon = name.lastIndexOf(':');
    if (colon >= 0) name = name.slice(colon + 1);
    name = name.trim();
    name = name.replace(/^[^A-Za-z0-9]+/, '').replace(/\s*\($/, '').trim();
    if (name.split(/\s+/).length >= 2 && name.length <= 80) return name;
  }
  return '';
}

export interface RecognisedDocument {
  category: UploadedDocCategory;
  title: string;
  companyName: string;
  issueDate: string;
  /** How many signals matched for the chosen category. */
  confidence: number;
}

/** Works out the document type, company and date from its text and file name. */
export function recognizeUploadedDocument(text: string, fileName = ''): RecognisedDocument {
  const haystack = `${fileName.replace(/[_-]+/g, ' ')}\n${text || ''}`;
  let best: { category: UploadedDocCategory; title: string; score: number } = { category: 'other', title: '', score: 0 };
  for (const signal of CATEGORY_SIGNALS) {
    const score = signal.patterns.filter(p => p.test(haystack)).length;
    if (score > best.score) best = { category: signal.category, title: signal.title, score };
  }
  const companyName = findCompanyName(text);
  // Prefer a date that is labelled as the document date.
  const labelled = (text || '').match(/\b(date|dated|tarikh|issue date|date of issue)\s*[:\-]?\s*([^\n]{6,30})/i);
  const issueDate = (labelled && findDates(labelled[2])[0]) || findDates((text || '').slice(0, 1500))[0] || '';
  const title = best.title ? (companyName ? `${best.title} - ${companyName}` : best.title) : '';
  return { category: best.category, title, companyName, issueDate, confidence: best.score };
}

export interface ContactDetails {
  displayName?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  website?: string;
}

/** Pulls contact details out of a resume or form's text. */
export function extractContactDetails(text: string): ContactDetails {
  const t = text || '';
  const out: ContactDetails = {};
  const email = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (email) out.email = email[0].toLowerCase();
  const phone = t.match(/(?:\+?6?0|\+65|\+?\d{2,3})?[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g)
    ?.map(p => p.trim())
    .find(p => p.replace(/\D/g, '').length >= 8 && p.replace(/\D/g, '').length <= 13 && !/^\d{4}-\d{2}-\d{2}$/.test(p));
  if (phone) out.phone = phone.replace(/\s{2,}/g, ' ');
  const linkedin = t.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/i);
  if (linkedin) out.linkedin = linkedin[0].startsWith('http') ? linkedin[0] : `https://${linkedin[0]}`;
  const website = t.match(/\bhttps?:\/\/(?!(?:[a-z]{2,3}\.)?linkedin\.com)[^\s)]+/i);
  if (website) out.website = website[0];
  // A resume usually starts with the person's name on its own line.
  const firstLine = t.split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
  if (/^[A-Za-z][A-Za-z.'@ -]{2,50}$/.test(firstLine) && !/@/.test(firstLine)) {
    const words = firstLine.split(/\s+/);
    if (words.length >= 2 && words.length <= 5 && !/\b(resume|curriculum|vitae|cv|profile|letter|certificate|payslip)\b/i.test(firstLine)) {
      out.displayName = words.map(w => (w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(' ');
    }
  }
  return out;
}

/** Reads a skills section ("Skills: SAP, Excel, Forklift") when there is one. */
export function extractSkillsSection(text: string): string[] {
  const lines = (text || '').split(/\r?\n/).map(l => l.trim());
  const idx = lines.findIndex(l => /^(key |core |technical )?skills?(\s*&\s*\w+)?\s*:?/i.test(l) && l.length < 80);
  if (idx < 0) return [];
  const inline = lines[idx].replace(/^[^:]*skills?[^:]*:?/i, '').trim();
  const block = inline ? [inline] : [];
  for (const l of lines.slice(idx + 1, idx + 8)) {
    if (!l || /^[A-Z][A-Z &]{3,}$/.test(l) || /:$/.test(l)) break;
    block.push(l);
  }
  return [...new Set(block.join(',').split(/[,;•|·\n]/).map(s => s.replace(/^[-*\s]+/, '').trim()).filter(s => s.length > 1 && s.length < 40))];
}

const ym = (v: unknown): string => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}`;
  const y = s.match(/^(\d{4})$/);
  if (y) return `${y[1]}-01`;
  const named = s.match(new RegExp(`^(${Object.keys(MONTHS).join('|')})\\.?\\s+(\\d{4})$`, 'i'));
  if (named) return `${named[2]}-${pad(MONTHS[named[1].toLowerCase()])}`;
  return /present|current|now|kini/i.test(s) ? '' : s;
};

const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export interface ExtractedProfile extends ContactDetails {
  professionalSummary?: string;
  address?: string;
  experience: Experience[];
  education: Education[];
  skills: string[];
}

/** Cleans what the AI returns so the profile screens can show and edit it. */
export function normalizeExtractedProfile(raw: any): ExtractedProfile {
  const r = raw && typeof raw === 'object' ? raw : {};
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const experience: Experience[] = (Array.isArray(r.experience) ? r.experience : [])
    .filter((e: any) => e && (str(e.company) || str(e.position)))
    .map((e: any) => {
      const end = str(e.endDate);
      const isCurrent = e.isCurrent === true || /present|current|now/i.test(end);
      return {
        id: newId('exp'),
        company: str(e.company),
        position: str(e.position) || str(e.title),
        industry: str(e.industry) || undefined,
        location: str(e.location) || undefined,
        startDate: ym(e.startDate),
        endDate: isCurrent ? '' : ym(end),
        description: Array.isArray(e.description) ? e.description.map(str).filter(Boolean).join('\n') : str(e.description),
        isCurrent,
      } as Experience;
    });
  const education: Education[] = (Array.isArray(r.education) ? r.education : [])
    .filter((e: any) => e && (str(e.school) || str(e.degree)))
    .map((e: any) => ({
      id: newId('edu'),
      school: str(e.school) || str(e.institution),
      degree: str(e.degree),
      field: str(e.field) || str(e.fieldOfStudy),
      startDate: ym(e.startDate),
      endDate: e.isCurrent ? '' : ym(e.endDate),
      isCurrent: e.isCurrent === true,
    }));
  const skills = [...new Set((Array.isArray(r.skills) ? r.skills : []).map(str).filter(Boolean))] as string[];
  const out: ExtractedProfile = { experience, education, skills };
  for (const k of ['displayName', 'email', 'phone', 'linkedin', 'website', 'address', 'professionalSummary'] as const) {
    const v = str(r[k] ?? (k === 'displayName' ? r.fullName || r.name : undefined));
    if (v) (out as any)[k] = v;
  }
  return out;
}

const SECTION_HEADINGS: Array<{ key: 'summary' | 'experience' | 'education' | 'skills' | 'other'; re: RegExp }> = [
  { key: 'summary', re: /^(professional |career )?(summary|profile|objective)$|^about me$/i },
  { key: 'experience', re: /^(work |professional |employment )?(experience|history)$|^employment$|^work history$/i },
  { key: 'education', re: /^education( (and|&) (training|qualifications?))?$|^academic (background|qualifications?)$|^qualifications?$/i },
  { key: 'skills', re: /^(key |core |technical )?skills?( (and|&) \w+)?$/i },
  { key: 'other', re: /^(certifications?|certificates|languages?|references?|projects?|awards?|interests|hobbies|achievements|training|courses)$/i },
];

/** Splits resume text into its headed sections ("WORK EXPERIENCE", "Education:" and so on). */
export function splitResumeSections(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current = 'header';
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const label = line.replace(/:$/, '').trim();
    const hit = line.length < 45 ? SECTION_HEADINGS.find(h => h.re.test(label)) : undefined;
    if (hit) { current = hit.key === 'other' ? `other:${label.toLowerCase()}` : hit.key; out[current] ||= []; continue; }
    (out[current] ||= []).push(line);
  }
  return out;
}

const DATE_WORD = `(?:${Object.keys(MONTHS).join('|')})\\.?\\s+\\d{4}|\\d{1,2}[/-]\\d{4}|\\d{4}-\\d{1,2}|\\d{4}`;
const RANGE = new RegExp(`(${DATE_WORD})\\s*(?:-|–|—|to|until)\\s*(${DATE_WORD}|present|current|now|kini|sekarang)`, 'i');

function rangeOf(line: string): { start: string; end: string; current: boolean } | null {
  const m = line.match(RANGE);
  if (!m) return null;
  const fix = (v: string) => ym(v.replace(/^(\d{1,2})[/-](\d{4})$/, '$2-$1'));
  const current = /present|current|now|kini|sekarang/i.test(m[2]);
  return { start: fix(m[1]), end: current ? '' : fix(m[2]), current };
}

/** Reads role blocks: a "Position, Company" or "Position | Company" line, a date range, then bullets. */
function parseExperienceBlocks(lines: string[]): Experience[] {
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (!l) { if (cur.length) { blocks.push(cur); cur = []; } continue; }
    cur.push(l);
  }
  if (cur.length) blocks.push(cur);
  const out: Experience[] = [];
  for (const block of blocks) {
    const bullet = /^[-*•·▪]\s*/;
    const heads = block.filter(l => !bullet.test(l));
    const range = heads.map(rangeOf).find(Boolean) || null;
    if (!range) continue;
    const titleLine = heads.find(l => !rangeOf(l) || l.replace(RANGE, '').replace(/[\s|,()–—-]+/g, '').length > 3);
    if (!titleLine) continue;
    const title = titleLine.replace(RANGE, '').replace(/\(\s*\)/g, '').replace(/[\s|,(–—-]+$/g, '').trim();
    const parts = title.split(/\s*[|@]\s*|\s+at\s+|\s*,\s*|\s+-\s+/).map(p => p.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    // Whichever part ends like a company name is the company; otherwise "Position, Company".
    const ci = parts.findIndex(p => COMPANY_SUFFIX.test(p));
    const company = ci >= 0 ? parts[ci] : parts[1];
    const position = ci >= 0 ? parts.filter((_, i) => i !== ci)[0] : parts[0];
    out.push({
      id: newId('exp'), company, position, startDate: range.start, endDate: range.end, isCurrent: range.current,
      description: block.filter(l => bullet.test(l)).map(l => l.replace(bullet, '')).join('\n'),
    } as Experience);
  }
  return out;
}

function parseEducationBlocks(lines: string[]): Education[] {
  const out: Education[] = [];
  const degreeRe = /\b(bachelor|master|doctor|phd|diploma|certificate|degree|sijil|b\.?sc|m\.?sc|b\.?a|m\.?a|mba|spm|stpm|foundation)\b/i;
  const schoolRe = /\b(university|universiti|college|kolej|institute|institut|school|sekolah|politeknik|polytechnic)\b/i;
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (const l of lines) { if (!l) { if (cur.length) { chunks.push(cur); cur = []; } } else cur.push(l); }
  if (cur.length) chunks.push(cur);
  // Resumes often list one school per line without blank lines.
  const groups = chunks.flatMap(ch => (ch.filter(l => degreeRe.test(l) || schoolRe.test(l)).length > 1 && ch.every(l => l.length < 120) && ch.length > 2 && ch.filter(l => rangeOf(l) || /^\d{4}$/.test(l)).length > 1) ? splitByDates(ch) : [ch]);
  for (const g of groups) {
    const text = g.join(' | ');
    const range = rangeOf(text) || (text.match(/\b(19|20)\d{2}\b/g)?.length ? { start: '', end: ym((text.match(/\b(19|20)\d{2}\b/g) || []).pop()), current: false } : null);
    const parts = g.join(',').replace(RANGE, '').split(/\s*[|,]\s*|\s+-\s+/).map(p => p.replace(/\(?\b(19|20)\d{2}\b\)?/g, '').trim()).filter(Boolean);
    const degree = parts.find(p => degreeRe.test(p) && !schoolRe.test(p)) || '';
    const school = parts.find(p => schoolRe.test(p)) || '';
    if (!degree && !school) continue;
    const fieldMatch = degree.match(/\b(?:in|of)\s+(.+)$/i);
    out.push({ id: newId('edu'), school, degree, field: fieldMatch ? fieldMatch[1].trim() : '', startDate: range?.start || '', endDate: range?.end || '', isCurrent: !!range?.current });
  }
  return out;
}

function splitByDates(lines: string[]): string[][] {
  const groups: string[][] = [];
  let cur: string[] = [];
  for (const l of lines) {
    cur.push(l);
    if (rangeOf(l) || /^\d{4}$/.test(l)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups;
}

/** Builds a profile extract from text alone, for when the AI reader is unavailable. */
export function heuristicExtractProfile(text: string): ExtractedProfile {
  const sections = splitResumeSections(text);
  const contact = extractContactDetails(text);
  if (!contact.displayName) {
    const label = (text || '').match(/^\s*(?:full\s+)?(?:name|nama(?: penuh)?)\s*[:\-]\s*([A-Za-z][A-Za-z.'@ -]{2,50})$/im);
    if (label) contact.displayName = label[1].trim().split(/\s+/).map(w => (w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(' ');
  }
  const out: ExtractedProfile = {
    ...contact,
    experience: parseExperienceBlocks(sections.experience || []),
    education: parseEducationBlocks(sections.education || []),
    skills: extractSkillsSection(text),
  };
  const summary = (sections.summary || []).filter(Boolean).join(' ').trim();
  if (summary) out.professionalSummary = summary.slice(0, 1200);
  const addr = (text || '').match(/^\s*(?:address|alamat)\s*[:\-]\s*(.+)$/im);
  if (addr) out.address = addr[1].trim();
  return out;
}

const same = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

/**
 * Works out what to add to the profile: new roles, schools and skills are
 * added, and contact details only fill fields that are empty. Nothing the
 * user already entered is overwritten.
 */
export function mergeExtractedIntoProfile(profile: Partial<UserProfile>, extracted: ExtractedProfile): Partial<UserProfile> {
  const updates: Partial<UserProfile> = {};
  const exp = profile.experience || [];
  const newExp = extracted.experience.filter(e => !exp.some(x => same(x.company, e.company) && same(x.position, e.position)));
  if (newExp.length) updates.experience = [...exp, ...newExp];
  const edu = profile.education || [];
  const newEdu = extracted.education.filter(e => !edu.some(x => same(x.school, e.school) && same(x.degree, e.degree)));
  if (newEdu.length) updates.education = [...edu, ...newEdu];
  const skills = profile.skills || [];
  const newSkills = extracted.skills.filter(s => !skills.some(x => same(x, s)));
  if (newSkills.length) updates.skills = [...skills, ...newSkills];
  const emptyName = !profile.displayName || profile.displayName === 'User';
  if (emptyName && extracted.displayName) updates.displayName = extracted.displayName;
  for (const k of ['phone', 'address', 'linkedin', 'website', 'professionalSummary'] as const) {
    if (!(profile[k] || '').trim() && extracted[k]) (updates as any)[k] = extracted[k];
  }
  return updates;
}

/** One line per change, for the confirmation screen. */
export function describeProfileUpdates(updates: Partial<UserProfile>, profile: Partial<UserProfile>): string[] {
  const lines: string[] = [];
  const added = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (updates.experience) lines.push(`Add ${added(updates.experience.length - (profile.experience?.length || 0), 'role', 'roles')}`);
  if (updates.education) lines.push(`Add ${added(updates.education.length - (profile.education?.length || 0), 'school', 'schools')}`);
  if (updates.skills) lines.push(`Add ${added(updates.skills.length - (profile.skills?.length || 0), 'skill', 'skills')}`);
  if (updates.displayName) lines.push(`Set your name to ${updates.displayName}`);
  if (updates.phone) lines.push(`Add phone ${updates.phone}`);
  if (updates.address) lines.push('Add your address');
  if (updates.linkedin) lines.push('Add your LinkedIn link');
  if (updates.website) lines.push('Add your website');
  if (updates.professionalSummary) lines.push('Add a professional summary');
  return lines;
}

/** True when the text reads like a resume: it has at least two of the usual headed sections. */
export function looksLikeResume(text: string): boolean {
  const sections = splitResumeSections(text || '');
  const count = ['summary', 'experience', 'education', 'skills'].filter(k => (sections[k] || []).some(Boolean)).length;
  return count >= 2;
}
