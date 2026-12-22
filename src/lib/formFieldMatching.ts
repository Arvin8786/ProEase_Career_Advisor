import type { UserProfile } from '@/types';

/**
 * Shared logic for filling forms from the user's profile. Used by the PDF
 * form filler (real fillable PDF fields) and by the label matcher that places
 * values next to printed labels such as "Name: ______".
 */

export type ProfileFieldKey =
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'address'
  | 'nationality'
  | 'dateOfBirth'
  | 'gender'
  | 'visaStatus'
  | 'jobTitle'
  | 'company'
  | 'school'
  | 'qualification'
  | 'linkedin'
  | 'website'
  | 'skills'
  | 'languages'
  | 'date'
  | 'signature'
  | 'noticePeriod'
  | 'expectedSalary'
  | 'annualLeave'
  | 'passportExpiry'
  | 'willingShift'
  | 'bonded'
  | 'dismissed'
  | 'passportValid'
  | 'willingOvertime'
  | 'emergencyName'
  | 'emergencyRelationship'
  | 'emergencyPhone'
  | 'emergencyAddress'
  | 'idNumber'
  | 'race'
  | 'religion'
  | 'maritalStatus'
  | 'drivingLicence'
  | 'refereeRelationship';

/** Keys a person answers once and saves (they are not part of a resume). */
export const ANSWER_KEYS: ProfileFieldKey[] = [
  'noticePeriod', 'expectedSalary', 'annualLeave', 'passportExpiry', 'willingShift', 'bonded', 'dismissed',
  'passportValid', 'willingOvertime', 'emergencyName', 'emergencyRelationship', 'emergencyPhone', 'emergencyAddress',
  'idNumber', 'race', 'religion', 'maritalStatus', 'drivingLicence',
];

/** Keys whose answer is Yes or No. */
export const YES_NO_KEYS: ProfileFieldKey[] = ['willingShift', 'bonded', 'dismissed', 'passportValid', 'willingOvertime'];

export const PROFILE_FIELD_LABELS: Record<ProfileFieldKey, string> = {
  fullName: 'Full Name',
  firstName: 'First Name',
  lastName: 'Last Name',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
  nationality: 'Nationality',
  dateOfBirth: 'Date of Birth',
  gender: 'Gender',
  visaStatus: 'Visa / Pass Status',
  jobTitle: 'Job Title',
  company: 'Company',
  school: 'School / University',
  qualification: 'Qualification',
  linkedin: 'LinkedIn',
  website: 'Website',
  skills: 'Skills',
  languages: 'Languages',
  date: 'Date',
  signature: 'Signature',
  noticePeriod: 'Notice period',
  expectedSalary: 'Expected salary',
  annualLeave: 'Annual leave balance',
  passportExpiry: 'Passport expiry date',
  willingShift: 'Willing to work shifts',
  bonded: 'Bonded by current company',
  dismissed: 'Ever dismissed from a job',
  passportValid: 'Passport still valid',
  willingOvertime: 'Able to work overtime',
  emergencyName: 'Emergency contact name',
  emergencyRelationship: 'Emergency contact relationship',
  emergencyPhone: 'Emergency contact phone',
  emergencyAddress: 'Emergency contact address',
  idNumber: 'ID / NRIC number',
  race: 'Race',
  religion: 'Religion',
  maritalStatus: 'Marital status',
  drivingLicence: 'Driving licence class',
  refereeRelationship: 'Referee relationship',
};

/** Fields with a fixed set of choices (used for ticking boxes and picking options). */
export const CHOICE_OPTIONS: Partial<Record<ProfileFieldKey, string[]>> = {
  gender: ['Male', 'Female'],
  maritalStatus: ['Single', 'Married', 'Divorced', 'Widowed'],
};

export type ProfileFieldValues = Partial<Record<ProfileFieldKey, string>>;

/** Formats a date the way most Malaysian and Singapore forms expect: DD/MM/YYYY. */
export function formatFormDate(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getFullYear()}`;
}

/** Turns stored dates like 1990-04-21 into 21/04/1990; leaves anything else as typed. */
export function formatProfileDate(value: string | undefined): string {
  const v = (value || '').trim();
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] || '', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}

/**
 * Builds the values a form can be filled with. Only real profile details are
 * returned; anything missing is left out so nothing invented ends up on a form.
 */
export function buildProfileFieldValues(
  profile: Partial<UserProfile> | null | undefined,
  options: { today?: Date; companyOverride?: string } = {},
): ProfileFieldValues {
  const values: ProfileFieldValues = {};
  const set = (key: ProfileFieldKey, value: unknown) => {
    const v = typeof value === 'string' ? value.trim() : '';
    if (v) values[key] = v;
  };
  if (!profile) {
    set('date', formatFormDate(options.today || new Date()));
    return values;
  }
  const name = profile.displayName && profile.displayName !== 'User' ? profile.displayName : '';
  set('fullName', name);
  const { first, last } = splitName(name);
  set('firstName', first);
  set('lastName', last);
  set('email', profile.email);
  set('phone', profile.phone);
  set('address', profile.address);
  set('nationality', profile.nationality);
  set('dateOfBirth', formatProfileDate(profile.dateOfBirth));
  set('gender', profile.gender);
  set('visaStatus', profile.visaStatus);
  const current = (profile.experience || []).find(e => e.isCurrent) || (profile.experience || [])[0];
  set('jobTitle', current?.position);
  set('company', options.companyOverride || current?.company);
  const edu = (profile.education || [])[0];
  set('school', edu?.school);
  set('qualification', [edu?.degree, edu?.field].filter(Boolean).join(' in '));
  set('linkedin', profile.linkedin);
  set('website', profile.website);
  set('skills', (profile.skills || []).join(', '));
  set('languages', (profile.languages || []).map(l => l?.name).filter(Boolean).join(', '));
  set('date', formatFormDate(options.today || new Date()));
  set('signature', profile.signatureURL);
  for (const key of ANSWER_KEYS) set(key, profile.formAnswers?.[key]);
  return values;
}

/** Lower-cases a label or field name and turns separators and camelCase into spaces. */
export function normaliseLabel(raw: string): string {
  return (raw || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-.:*()[\]/\\#|]+/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/'s\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Labels about somebody else (an emergency contact, a referee, a parent...).
export const OTHER_PERSON = /\b(emergency|next of kin|kin|referee|reference|spouse|husband|wife|father|mother|parent|guardian|witness|supervisor|manager|hr|recruiter|interviewer|approved by|approver|issued by|authori[sz]ed|employer s|company s|waris|kecemasan|penjamin|rujukan|suami|isteri|bapa|ibu|penjaga|saksi|pasangan|pengesah)\b/;

const RULES: Array<{ key: ProfileFieldKey | null; test: RegExp }> = [
  // Answers a person saves once; these come before the generic "salary / passport" block below.
  { key: 'idNumber', test: /\b(nric|ic no|ic number|identity card|identification (no|number)|mykad|national id|id no|id number|fin no|nric fin|kad pengenalan|no k ?p|nombor k ?p|mykad no)\b/ },
  { key: 'race', test: /\b(race|ethnic|ethnicity|bangsa)\b/ },
  { key: 'religion', test: /\b(religion|agama)\b/ },
  { key: 'maritalStatus', test: /\b(marital|marriage status|status perkahwinan|taraf perkahwinan|perkahwinan|civil status)\b/ },
  { key: 'drivingLicence', test: /\b(driving licen[cs]e|driver s licen[cs]e|licen[cs]e class|class of licen[cs]e)\b/ },
  { key: 'noticePeriod', test: /\b(resignation )?notice( period)?\b|\b(tempoh )?notis\b/ },
  { key: 'expectedSalary', test: /\b(expected|desired|salary expectation|expectation)\b.*\b(salary|pay|remuneration)\b|\bsalary (expectation|expected)\b|\bgaji (yang )?(dijangka|diharapkan|dipohon|dikehendaki)\b|\bjangkaan gaji\b/ },
  { key: 'annualLeave', test: /\b(annual leave|leave balance|leave entitlement|cuti tahunan)\b/ },
  { key: 'passportExpiry', test: /\bpassport\b.*\b(expiry|expiration|expires|valid until)\b|\b(expiry|expiration)\b.*\bpassport\b/ },
  // Details about a company rather than the person, so not ours to fill.
  { key: null, test: /\b(company|employer|organi[sz]ation|office)\b.*\b(address|phone|tel|email|e mail|fax|registration|reg no)\b/ },
  { key: 'fullName', test: /\bname as (per|in|shown)\b/ },
  // "Date Signed" asks for a date, not the signature, so it must come before the signature rule.
  { key: 'date', test: /^(date|dated|today date|date signed|date of signing|signed date|signed on|signature date|date of signature|tarikh|tarikh tandatangan)( \d+)?$/ },
  { key: null, test: /\b(bank|account|ic|nric|mykad|passport|kad pengenalan|no kp|fin|ssn|tax|epf|cpf|socso|salary|amount|ref|reference no|file)\b/ },
  { key: 'signature', test: /\b(signature|tandatangan|sign here|signed by|applicant sign|employee sign|signed)\b/ },
  { key: 'dateOfBirth', test: /\b(date of birth|birth date|birthdate|dob|d o b|tarikh lahir)\b/ },
  { key: 'firstName', test: /\b(first name|given name|forename|fname)\b/ },
  { key: 'lastName', test: /\b(last name|surname|family name|lname)\b/ },
  { key: 'email', test: /\b(e ?mail|e ?mel|emel)\b/ },
  { key: 'phone', test: /\b(phone|mobile|telephone|telefon|tel|contact no|contact number|hp|h p|handphone|no tel|bimbit)\b|^contact$/ },
  { key: 'linkedin', test: /\blinked ?in\b/ },
  { key: 'website', test: /\b(website|portfolio|url)\b/ },
  { key: 'address', test: /\b(address|residence|residential|alamat)\b/ },
  { key: 'nationality', test: /\b(nationality|citizenship|warganegara|kewarganegaraan)\b/ },
  { key: 'gender', test: /\b(gender|sex|jantina)\b/ },
  { key: 'visaStatus', test: /\b(visa|work pass|pass type|residency status|immigration status)\b/ },
  { key: null, test: /\b(position|role|job)\b.*\b(applied|applying|apply)\b|\bjawatan\b.*\b(dipohon|dimohon|pohon)\b|\bpermohonan\b/ },
  { key: 'jobTitle', test: /\b(job title|current position|position|designation|occupation|current role|jawatan|pekerjaan)\b/ },
  { key: 'company', test: /\b(company|employer|organi[sz]ation|current employer|majikan)\b/ },
  { key: 'school', test: /\b(school|university|college|institution|institute)\b/ },
  { key: 'qualification', test: /\b(qualification|degree|diploma|education level|highest education)\b/ },
  { key: 'skills', test: /\bskills?\b/ },
  { key: 'languages', test: /\blanguages?\b/ },
  { key: 'fullName', test: /\b(full name|name of applicant|applicant name|employee name|candidate name|staff name|your name|nama|name)\b/ },
  { key: 'date', test: /^(date|dated|today date|date signed|tarikh)$/ },
];

const QUESTION_RULES: Array<{ key: ProfileFieldKey; test: RegExp }> = [
  { key: 'passportExpiry', test: /\bpassport\b.*\b(expiry|expiration|expires)\b/ },
  { key: 'passportValid', test: /\bpassport\b.*\bvalid\b/ },
  { key: 'willingShift', test: /\b(willing|able|ready)\b.*\bshifts?\b|\bshift work\b/ },
  { key: 'bonded', test: /\bbonded\b|\bbond\b/ },
  { key: 'dismissed', test: /\b(dismissed|terminated|sacked|fired)\b/ },
  { key: 'willingOvertime', test: /\b(ot|overtime)\b/ },
];

/** The value for a label. "Last 4 characters of your NRIC" gets just the last four. */
export function valueForLabel(key: ProfileFieldKey, label: string, values: ProfileFieldValues): string | undefined {
  const v = values[key];
  if (!v) return v;
  if (key === 'idNumber' && /\blast\s*(4|four)\b/i.test(label)) return v.replace(/\s+/g, '').slice(-4);
  return v;
}

/**
 * Matches a yes/no question such as "Are you willing to work on shift?" to the
 * answer saved in the profile. Only questions are matched, never statements.
 */
export function matchQuestion(text: string): ProfileFieldKey | null {
  const raw = (text || '').trim();
  if (raw.length < 12 || raw.length > 160) return null;
  const t = normaliseLabel(raw);
  if (!/\?\s*$/.test(raw) && !/^(\d+\s*)?(are you|do you|have you|is your|can you|will you|if yes|if so|has your)\b/.test(t) && !/^\d+ (are|do|have|is|can|will|if)\b/.test(t)) return null;
  for (const rule of QUESTION_RULES) if (rule.test.test(t)) return rule.key;
  return null;
}

/**
 * Works out which profile detail a form label or PDF field name asks for.
 * Returns null when the label is about someone else or is not a personal detail.
 */
export function matchProfileField(label: string): ProfileFieldKey | null {
  const normalised = normaliseLabel(label);
  if (!normalised || normalised.length > 60) return null;
  if (OTHER_PERSON.test(normalised)) return null;
  // "Address (as per IC)" still asks for the address; the ID words only say where it is copied from.
  const text = normalised.replace(/ (as )?((per|in|on|shown in|according to) )?(my |the )?(ic|nric|mykad|passport)$/, '') || normalised;
  for (const rule of RULES) {
    if (rule.test.test(text)) return rule.key;
  }
  // PDF field names are often run together ("emailaddress", "mobileno").
  return COMPACT_FIELDS[text.replace(/ /g, '')] ?? null;
}

const COMPACT_FIELDS: Record<string, ProfileFieldKey> = Object.fromEntries(
  Object.entries({
    fullName: ['fullname', 'applicantname', 'candidatename', 'employeename', 'yourname', 'nameofapplicant', 'namapenuh'],
    firstName: ['firstname', 'givenname'],
    lastName: ['lastname', 'familyname'],
    email: ['emailaddress', 'emailid', 'emailadd'],
    phone: ['phoneno', 'phonenumber', 'mobileno', 'mobilenumber', 'mobilephone', 'contactno', 'contactnumber', 'telno', 'telephoneno', 'telephonenumber', 'handphoneno', 'hpno', 'notelefon', 'nombortelefon'],
    address: ['homeaddress', 'currentaddress', 'residentialaddress', 'mailingaddress', 'permanentaddress', 'correspondenceaddress', 'streetaddress'],
    dateOfBirth: ['dateofbirth', 'birthdate', 'tarikhlahir'],
    jobTitle: ['jobtitle', 'currentposition', 'currentjobtitle'],
    company: ['companyname', 'nameofcompany', 'employername', 'nameofemployer', 'currentemployer', 'currentcompany'],
    nationality: ['kewarganegaraan'],
  } as Record<ProfileFieldKey, string[]>).flatMap(([key, names]) => names.map(n => [n, key as ProfileFieldKey])),
);

export interface LabelCandidate {
  page: number;
  text: string;
  /** Left edge, percent of page width. */
  x: number;
  /** Baseline, percent of page height from the top. */
  y: number;
  /** Width, percent of page width. */
  widthPct: number;
  /** Text height, percent of page height (when known). */
  heightPct?: number;
}

export interface PlannedFill {
  key: ProfileFieldKey;
  label: string;
  page: number;
  x: number;
  /** Rough top of the value (percent from the top). Prefer `baseline` when the page size is known. */
  y: number;
  /** Baseline of the printed label, percent from the top. The value should sit on it. */
  baseline: number;
  value: string;
}

/** Top position (percent) that puts text of this size on the given baseline. */
export function topForBaseline(baselinePct: number, fontPx: number, pageHeightPx: number, insetTopPx = 2): number {
  if (!pageHeightPx) return Math.max(0, baselinePct - 1.8);
  return Math.max(0, baselinePct - ((insetTopPx + fontPx * 0.945) / pageHeightPx) * 100);
}

/** Profile details a form asks for that the profile doesn't have yet. */
export function findMissingProfileFields(candidates: LabelCandidate[], values: ProfileFieldValues): ProfileFieldKey[] {
  const missing = new Set<ProfileFieldKey>();
  for (const item of candidates) {
    const raw = item.text.trim();
    const colon = raw.indexOf(':');
    const labelPart = (colon >= 0 ? raw.slice(0, colon) : raw.replace(/[_.…]{2,}.*$/, '')).trim();
    if (!labelPart || labelPart.split(/\s+/).length > 6) continue;
    const afterLabel = colon >= 0 ? raw.slice(colon + 1) : raw.slice(labelPart.length);
    if (!BLANK.test(afterLabel)) continue;
    if (colon < 0 && !/[_.…]{2,}/.test(raw)) continue; // a plain word, not a label with a blank
    const key = matchProfileField(labelPart);
    if (key && !values[key] && !isUnderOtherPersonHeading(item, candidates)) missing.add(key);
  }
  return [...missing];
}

const BLANK = /^[_.\s…-]*$/;

const SECTION_HEADING = /^(section|part|bahagian|seksyen)\s*[a-z0-9]{1,3}\b/i;

/** True when a text run looks like a section heading ("Section B: Emergency Contact", "REFEREES"). */
function isSectionHeading(text: string): boolean {
  const t = text.trim();
  if (SECTION_HEADING.test(t)) return true;
  const letters = t.replace(/[^A-Za-z]/g, '');
  return letters.length >= 4 && letters === letters.toUpperCase() && !BLANK_RUN.test(t) && !/:\s*$/.test(t);
}

const BLANK_RUN = /[_.…]{3,}/;

/**
 * True when the label sits under a heading about someone else, such as
 * "Section B: Emergency Contact" followed by a plain "Name:".
 */
export function isUnderOtherPersonHeading(item: LabelCandidate, candidates: LabelCandidate[]): boolean {
  let nearest: LabelCandidate | null = null;
  for (const other of candidates) {
    if (other === item || other.page !== item.page || other.y >= item.y - 0.5) continue;
    if (!isSectionHeading(other.text)) continue;
    if (!nearest || other.y > nearest.y) nearest = other;
  }
  if (!nearest) return false;
  // A heading read in pieces ("SECTION E:" then "EMERGENCY CONTACT") is one heading.
  const lineRuns = candidates
    .filter(c => c.page === item.page && Math.abs(c.y - nearest!.y) < 0.6)
    .sort((a, b) => a.x - b.x);
  let headingText = nearest.text;
  const start = lineRuns.indexOf(nearest);
  for (let i = start + 1; i < lineRuns.length && lineRuns[i].x - (lineRuns[i - 1].x + lineRuns[i - 1].widthPct) < 3; i++) headingText += ` ${lineRuns[i].text}`;
  for (let i = start - 1; i >= 0 && lineRuns[i + 1].x - (lineRuns[i].x + lineRuns[i].widthPct) < 3; i--) headingText = `${lineRuns[i].text} ${headingText}`;
  if (!OTHER_PERSON.test(normaliseLabel(headingText))) return false;
  // A wide empty band between the heading and the label means that section has ended.
  const between = candidates
    .filter(c => c.page === item.page && c.y > nearest!.y && c.y < item.y)
    .map(c => c.y)
    .sort((a, b) => a - b);
  let previous = nearest.y;
  for (const y of [...between, item.y]) {
    if (y - previous > SECTION_GAP_PCT) return false;
    previous = y;
  }
  return true;
}

/** An empty band taller than this (percent of page height) ends a section. */
const SECTION_GAP_PCT = 8;

/**
 * Places profile values next to printed labels such as "Name:" or
 * "Email ________". Skips sentences, labels about other people, and labels
 * that already have text written after them on the same line.
 */
export function planLabelFills(candidates: LabelCandidate[], values: ProfileFieldValues): PlannedFill[] {
  const fills: PlannedFill[] = [];
  const used = new Set<string>();

  for (const item of candidates) {
    const raw = item.text.trim();
    if (!raw) continue;
    // "Name: ________" may come as one text run; keep only the label part.
    const colon = raw.indexOf(':');
    const labelPart = (colon >= 0 ? raw.slice(0, colon) : raw.replace(/[_.…]{2,}.*$/, '')).trim();
    if (!labelPart || labelPart.split(/\s+/).length > 6) continue;
    const afterLabel = colon >= 0 ? raw.slice(colon + 1) : raw.slice(labelPart.length);
    if (!BLANK.test(afterLabel)) continue; // something already written in the same run

    const key = matchProfileField(labelPart);
    if (!key) continue;
    const value = values[key];
    if (!value) continue;
    if (isUnderOtherPersonHeading(item, candidates)) continue;
    const usedKey = `${key}@${item.page}@${Math.round(item.y)}`;
    if (used.has(usedKey)) continue;

    const charWidth = item.widthPct / Math.max(1, raw.length);
    const labelEnd = item.x + charWidth * (labelPart.length + (colon >= 0 ? 1 : 0));

    // Look for writing already on the line, to the right of the label.
    const filledAlready = candidates.some(other =>
      other !== item &&
      other.page === item.page &&
      Math.abs(other.y - item.y) < 0.9 &&
      other.x >= labelEnd - 0.5 &&
      other.x <= labelEnd + 35 &&
      !BLANK.test(other.text) &&
      matchProfileField(other.text.replace(/:.*$/, '')) === null &&
      !/:\s*$/.test(other.text)
    );
    if (filledAlready) continue;

    used.add(usedKey);
    fills.push({
      key,
      label: PROFILE_FIELD_LABELS[key],
      page: item.page,
      x: Math.min(88, labelEnd + 1.2),
      y: Math.max(1, item.y - 1.8),
      baseline: item.y,
      value,
    });
  }
  return fills;
}

/** A line that asks for something and leaves room to answer: "Name: ____", "Phone:" or "Address ........". */
const BLANK_AFTER_LABEL = /^(.{2,60}?)\s*(?::\s*(?:_{2,}|\.{3,}|-{3,}|\[\s*\]|\s*)|_{3,}|\.{4,})\s*$/;

/**
 * True when the text looks like a form to fill in: at least two lines ask for
 * details in the profile and leave a blank to write in. A resume that merely
 * lists "Email: a@b.com" is not a form.
 */
export function looksLikeForm(text: string): boolean {
  const keys = new Set<ProfileFieldKey>();
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.replace(/\t+/g, ' ').trim();
    const m = line.match(BLANK_AFTER_LABEL);
    if (!m) continue;
    const key = matchProfileField(m[1]);
    if (key) keys.add(key);
  }
  return keys.size >= 2;
}
