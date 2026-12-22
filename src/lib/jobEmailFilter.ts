/**
 * Decides which Gmail messages are real career updates (interviews,
 * application confirmations, assessments, offers, rejections). Works without
 * AI; the AI reader only refines what passes here.
 */

export type JobEmailStatus =
  | 'Interview' | 'Application Received' | 'Assessment' | 'Rejection'
  | 'Offer' | 'Withdrawn' | 'Closed' | 'Expired' | 'Irrelevant';

export interface JobEmailInfo { status: JobEmailStatus; company: string; position: string }

/** Senders that are never a hiring update. */
export const BLOCKED_SENDERS = [
  'coursera', 'tng ewallet', 'tng digital', 'ctos', 'linkedin learning', 'grab', 'foodpanda', 'shopee',
  'lazada', 'agoda', 'gamma', 'harvard', 'airasia', 'expedia', 'booking.com', 'airbnb', 'uber', 'netflix',
  'spotify', 'udemy', 'medium.com', 'quora', 'facebookmail', 'twitter', 'pinterest',
];

/** Subjects or text that mark marketing, receipts and job-alert digests. */
const NOISE = [
  /\bnewsletters?\b/, /\bdigest\b/, /\bunsubscribe\b/, /\bbooking\b/, /\breservation\b/, /\breceipt\b/, /\binvoice\b/,
  /\bflights?\b/, /\bhotel\b/, /\b(on )?sale\b/, /\bdiscount\b/, /\bpromo(tion)?s?\b/, /\bverification code\b/,
  /\bone[- ]time (code|password)\b/, /\bspecial offer\b/, /\blimited[- ]time\b/, /\b\d+% off\b/, /\bvoucher\b/,
  /\bjobs? (you may|for you|alert|recommendations?)\b/, /\bnew jobs? (for|matching|in)\b/, /\bjobs? matching\b/,
  /\brecommended jobs?\b/, /\bsee who viewed\b/, /\binvitation to connect\b/, /\bwants to connect\b/,
  /\bwebinar\b/, /\bcourse\b/, /\bsubscription\b/,
];

const RULES: Array<{ status: JobEmailStatus; patterns: RegExp[] }> = [
  { status: 'Rejection', patterns: [/\bunfortunately\b/, /\bregret to (inform|tell)\b/, /\bnot (be )?(moving|proceeding|progressing) forward\b/, /\bother candidates\b/, /\bnot (been )?selected\b/, /\bwill not be (moving|proceeding)\b/, /\bunsuccessful\b/, /\bdecided not to (proceed|move)\b/] },
  { status: 'Withdrawn', patterns: [/\bapplication (has been )?withdrawn\b/, /\byou (have )?withdrawn\b/, /\bwithdrew your application\b/] },
  { status: 'Closed', patterns: [/\bposition (has been|is now) (filled|closed)\b/, /\b(job|vacancy|role) (is |has been )?closed\b/, /\bno longer (accepting|available)\b/] },
  { status: 'Offer', patterns: [/\bjob offer\b/, /\boffer letter\b/, /\bletter of offer\b/, /\boffer of employment\b/, /\bpleased to offer\b/, /\bdelighted to offer\b/, /\bextend (you )?an offer\b/, /\bemployment offer\b/, /\bcompensation package\b/] },
  { status: 'Interview', patterns: [/\binterviews?\b/, /\bscreening call\b/, /\b(phone|video) (call|screen)\b/, /\b(first|second|third|final) round\b/, /\bmeet (with )?(our|the) (hiring|team|recruiter)\b/, /\bhiring manager\b/, /\bschedule a (call|chat|time)\b/] },
  { status: 'Assessment', patterns: [/\bassessments?\b/, /\bcoding (test|challenge)\b/, /\btechnical test\b/, /\bhackerrank\b/, /\bcodility\b/, /\bonline test\b/, /\bpsychometric\b/, /\btake[- ]home (task|assignment)\b/] },
  { status: 'Application Received', patterns: [/\bapplication (received|confirmation|submitted)\b/, /\bthank you for applying\b/, /\bthanks for applying\b/, /\breceived your application\b/, /\bsuccessfully (applied|submitted)\b/, /\byou applied (for|to)\b/, /\bapplication (was|has been) sent\b/, /\bupdate on your application\b/, /\byour application (to|for|with)\b/] },
];

export function isBlockedSender(from: string): boolean {
  const f = (from || '').toLowerCase();
  return BLOCKED_SENDERS.some(term => f.includes(term));
}

/** Company from "Acme Careers <jobs@acme.com>" or the sender's domain. */
export function companyFromSender(from: string): string {
  const generic = /^(no[- ]?reply|careers?|jobs?|recruit(ing|ment|er)?|talent|hr|hiring|info|team|notifications?|mail|do[- ]not[- ]reply)$/i;
  const display = (from.match(/^\s*"?([^"<]+?)"?\s*</) || [])[1]?.trim() || '';
  const cleaned = display.replace(/\b(careers?|recruit(ing|ment|er)?|talent( acquisition)?|hr|hiring|jobs?|team|notifications?|no[- ]?reply)\b/gi, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length > 1 && !generic.test(cleaned)) return cleaned;
  const domain = (from.match(/@([a-z0-9.-]+)/i) || [])[1] || '';
  const parts = domain.split('.').filter(p => !['com', 'my', 'sg', 'co', 'org', 'net', 'mail', 'email', 'careers', 'jobs'].includes(p.toLowerCase()));
  const name = parts[parts.length - 1] || '';
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
}

/** Works out the status of an email from its subject, snippet and sender alone. */
export function heuristicClassifyJobEmail(subject: string, snippet: string, from: string): JobEmailInfo {
  const none: JobEmailInfo = { status: 'Irrelevant', company: '', position: '' };
  if (isBlockedSender(from)) return none;
  const subj = (subject || '').toLowerCase();
  const text = `${subj} ${(snippet || '').toLowerCase()}`;
  const noisy = NOISE.some(p => p.test(text));
  let status: JobEmailStatus = 'Irrelevant';
  for (const rule of RULES) {
    if (rule.patterns.some(p => p.test(text))) { status = rule.status; break; }
  }
  if (status === 'Irrelevant') return none;
  // Marketing wording only blocks an email when nothing in the subject itself shows a hiring step.
  if (noisy && !RULES.some(r => r.status === status && r.patterns.some(p => p.test(subj)))) return none;
  const position = (subject || '').replace(/^((re|fwd?):\s*)+/gi, '').replace(/^(your )?application (for|to)\s*/i, '').trim();
  return { status, company: companyFromSender(from), position };
}

/** Gmail search that targets hiring steps and leaves out promotions and social mail. */
export function buildGmailQuery(afterDate: string, userSearch = ''): string {
  const terms = [
    'interview', '"application received"', '"received your application"', '"thank you for applying"',
    '"application status"', '"update on your application"', '"your application"', '"job offer"', '"offer letter"',
    '"letter of offer"', '"technical test"', '"coding challenge"', 'assessment', '"first round"', '"second round"',
    '"final round"', '"hiring manager"', '"next steps"', 'unfortunately', '"not moving forward"', '"other candidates"',
  ];
  const base = `(${terms.join(' OR ')}) -category:promotions -category:social -category:forums after:${afterDate}`;
  return userSearch.trim() ? `(${userSearch.trim()}) ${base}` : base;
}
