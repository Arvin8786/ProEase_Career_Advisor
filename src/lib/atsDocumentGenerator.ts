import { UserProfile } from '@/types';
import { cleanDocumentAsterisks } from './limits';

/**
 * Intelligent ATS Document Generator Engine
 * Guarantees that documents always generate successfully with high-impact,
 * ATS-compliant Markdown structure, even if external AI models hit rate limits or quotas.
 */

/**
 * Formats a date range for a resume line. Missing dates are left out rather
 * than invented, so a resume never shows years the person did not enter.
 */
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Shows a stored 2021-03 month as "Mar 2021"; anything else is left as typed. */
export function formatResumeMonth(value?: string): string {
  const v = (value || '').trim();
  const m = v.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${MONTH_NAMES[+m[2] - 1]} ${m[1]}` : v;
}

export function formatDateRange(start?: string, end?: string, isCurrent?: boolean): string {
  const from = formatResumeMonth(start);
  const to = isCurrent ? 'Present' : formatResumeMonth(end);
  if (from && to) return `${from} - ${to}`;
  return from || to;
}

export function generateAtsResume(profile: UserProfile, futureJobTitle?: string): string {
  const name = profile.displayName || 'Career Candidate';
  const contactParts: string[] = [];
  if (profile.email) contactParts.push(profile.email);
  if (profile.phone) contactParts.push(profile.phone);
  if (profile.address) contactParts.push(profile.address);
  if (profile.linkedin) contactParts.push(profile.linkedin);
  if (profile.website) contactParts.push(profile.website);

  const contactLine = contactParts.join(' | ');

  // Only the user's own summary is used. No invented summary is added.
  const summary = (profile.professionalSummary || '').trim();

  let markdown = `# ${name.toUpperCase()}\n`;
  if (futureJobTitle) markdown += `${futureJobTitle}\n`;
  if (contactLine) markdown += `${contactLine}\n\n`;
  if (summary) markdown += `## PROFESSIONAL SUMMARY\n${summary}\n\n`;

  // Core Competencies / Skills
  if (profile.skills && profile.skills.length > 0) {
    markdown += `## CORE COMPETENCIES & TECHNICAL SKILLS\n`;
    markdown += `${profile.skills.join(' • ')}\n\n`;
  }

  // Work Experience
  if (profile.experience && profile.experience.length > 0) {
    markdown += `## PROFESSIONAL EXPERIENCE\n\n`;
    profile.experience.forEach(exp => {
      const dates = formatDateRange(exp.startDate, exp.endDate, exp.isCurrent);
      markdown += `### ${[exp.position, exp.company].filter(Boolean).join(' | ') || 'Experience'}\n`;
      const meta = [dates, exp.location].filter(Boolean).join(' | ');
      markdown += meta ? `*${meta}*\n\n` : `\n`;

      if (exp.description) {
        // Split description by newlines or bullets
        const lines = exp.description.split('\n').map(l => l.trim()).filter(Boolean);
        lines.forEach(l => {
          const cleanLine = l.replace(/^[-*•]\s*/, '');
          markdown += `• ${cleanLine}\n`;
        });
      }
      markdown += `\n`;
    });
  }

  // Education
  if (profile.education && profile.education.length > 0) {
    markdown += `## EDUCATION\n\n`;
    profile.education.forEach(edu => {
      const dates = formatDateRange(edu.startDate, edu.endDate, edu.isCurrent);
      markdown += `### ${[edu.degree, edu.field].filter(Boolean).join(' in ') || edu.school || 'Education'}\n`;
      const eduMeta = [edu.school, dates ? `*${dates}*` : ''].filter(Boolean).join(' | ');
      markdown += eduMeta ? `${eduMeta}\n\n` : `\n`;
    });
  }

  // Certifications
  if (profile.certifications && profile.certifications.length > 0) {
    markdown += `## CERTIFICATIONS & LICENSES\n\n`;
    profile.certifications.forEach(cert => {
      markdown += `• **${cert.name}** – ${cert.issuer}${cert.date ? ` (${cert.date})` : ''}\n`;
    });
    markdown += `\n`;
  }

  // Languages
  if (profile.languages && profile.languages.length > 0) {
    markdown += `## LANGUAGES\n\n`;
    const langStr = profile.languages.map(l => `${l.name} (${l.proficiency})`).join(' • ');
    markdown += `${langStr}\n\n`;
  }

  // References
  const visibleRefs = (profile.references || []).filter(r => r.isVisible !== false);
  markdown += `## REFERENCES\n\n`;
  if (visibleRefs.length > 0) {
    visibleRefs.forEach(r => {
      markdown += `• **${r.name}**, ${r.position} at ${r.company}${r.email ? ` | ${r.email}` : ''}${r.phone ? ` | ${r.phone}` : ''}\n`;
    });
  } else {
    markdown += `References are available upon Request.\n`;
  }

  return cleanDocumentAsterisks(markdown);
}

export function generateAtsTailoredResume(
  profile: UserProfile, 
  targetJobTitle: string, 
  targetCompany?: string, 
  jobDescription?: string
): string {
  const name = profile.displayName || 'Career Candidate';
  const contactParts: string[] = [];
  if (profile.email) contactParts.push(profile.email);
  if (profile.phone) contactParts.push(profile.phone);
  if (profile.address) contactParts.push(profile.address);
  if (profile.linkedin) contactParts.push(profile.linkedin);
  if (profile.website) contactParts.push(profile.website);

  const contactLine = contactParts.join(' | ');

  const companyTarget = targetCompany ? ` at ${targetCompany}` : '';
  const ownSummary = (profile.professionalSummary || '').trim();
  const summary = ownSummary || `Accomplished and results-driven professional dedicated to excelling as ${targetJobTitle}${companyTarget}. Leverages a comprehensive background in project execution, collaborative teamwork, and operational excellence to drive high-impact results aligned with organizational strategic priorities.`;

  let markdown = `# ${name.toUpperCase()}\n`;
  markdown += `### TARGET POSITION: ${targetJobTitle.toUpperCase()}${targetCompany ? ` — ${targetCompany.toUpperCase()}` : ''}\n`;
  if (contactLine) markdown += `${contactLine}\n\n`;
  markdown += `## TARGETED EXECUTIVE SUMMARY\n${summary}\n\n`;

  // Tailored Competencies
  if (profile.skills && profile.skills.length > 0) {
    markdown += `## TARGET ALIGNED COMPETENCIES & EXPERTISE\n`;
    markdown += `${profile.skills.join(' • ')}\n\n`;
  }

  // Experience
  if (profile.experience && profile.experience.length > 0) {
    markdown += `## RELEVANT PROFESSIONAL EXPERIENCE\n\n`;
    profile.experience.forEach(exp => {
      const dates = formatDateRange(exp.startDate, exp.endDate, exp.isCurrent);
      markdown += `### ${[exp.position, exp.company].filter(Boolean).join(' | ') || 'Experience'}\n`;
      const meta = [dates, exp.location].filter(Boolean).join(' | ');
      markdown += meta ? `*${meta}*\n\n` : `\n`;

      if (exp.description) {
        const lines = exp.description.split('\n').map(l => l.trim()).filter(Boolean);
        lines.forEach(l => {
          const cleanLine = l.replace(/^[-*•]\s*/, '');
          markdown += `• ${cleanLine}\n`;
        });
      }
      markdown += `\n`;
    });
  }

  // Education
  if (profile.education && profile.education.length > 0) {
    markdown += `## EDUCATION\n\n`;
    profile.education.forEach(edu => {
      const dates = formatDateRange(edu.startDate, edu.endDate, edu.isCurrent);
      markdown += `### ${[edu.degree, edu.field].filter(Boolean).join(' in ') || edu.school || 'Education'}\n`;
      const eduMeta = [edu.school, dates ? `*${dates}*` : ''].filter(Boolean).join(' | ');
      markdown += eduMeta ? `${eduMeta}\n\n` : `\n`;
    });
  }

  // Certifications
  if (profile.certifications && profile.certifications.length > 0) {
    markdown += `## CERTIFICATIONS\n\n`;
    profile.certifications.forEach(cert => {
      markdown += `• **${cert.name}** – ${cert.issuer}${cert.date ? ` (${cert.date})` : ''}\n`;
    });
    markdown += `\n`;
  }

  // References
  const visibleRefs = (profile.references || []).filter(r => r.isVisible !== false);
  markdown += `## REFERENCES\n\n`;
  if (visibleRefs.length > 0) {
    visibleRefs.forEach(r => {
      markdown += `• **${r.name}**, ${r.position} at ${r.company}${r.email ? ` | ${r.email}` : ''}${r.phone ? ` | ${r.phone}` : ''}\n`;
    });
  } else {
    markdown += `References are available upon Request.\n`;
  }

  return cleanDocumentAsterisks(markdown);
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

/**
 * Converts a notice period such as "2 weeks", "1 month", "17 days" or "30" to
 * a number of days. Unknown text falls back to 30 days. The whole number is
 * read, so "17 days" is 17 (not 7) and "12 months" is 360 (not 60).
 */
export function noticePeriodToDays(noticePeriodStr: string = '1 month'): number {
  const lower = (noticePeriodStr || '').toLowerCase().trim();
  if (/^\d+$/.test(lower)) return Math.max(0, parseInt(lower, 10));
  const normalised = lower.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, w => String(NUMBER_WORDS[w]));
  const match = normalised.match(/(\d+)\s*(day|week|month)/);
  if (match) {
    const num = parseInt(match[1], 10);
    if (match[2] === 'day') return num;
    if (match[2] === 'week') return num * 7;
    return num * 30;
  }
  if (/\bweek\b/.test(normalised)) return 7;
  if (/\bmonth\b/.test(normalised)) return 30;
  return 30;
}

export function calculateLastWorkingDay(startDateStr?: string, noticePeriodStr: string = '1 month'): { formattedDate: string; lastWorkingDay: string; daysCount: number } {
  let baseDate = new Date();
  if (startDateStr && startDateStr.trim()) {
    const trimmed = startDateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      baseDate = new Date(y, m - 1, d);
    } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
      const [d, m, y] = trimmed.split('/').map(Number);
      baseDate = new Date(y, m - 1, d);
    } else {
      const parsed = new Date(trimmed.includes('T') ? trimmed : `${trimmed}T00:00:00`);
      if (!isNaN(parsed.getTime())) baseDate = parsed;
    }
  }

  const formattedDate = baseDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const daysToAdd = noticePeriodToDays(noticePeriodStr);
  // Calendar arithmetic keeps the date right across daylight-saving changes.
  const lastDay = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + daysToAdd);
  const lastWorkingDay = lastDay.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  return { formattedDate, lastWorkingDay, daysCount: daysToAdd };
}

export function generateAtsCoverLetter(
  profile: UserProfile, 
  companyName: string, 
  jobTitle: string,
  documentDate?: string
): string {
  const name = profile.displayName || 'Candidate';
  let today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  if (documentDate && documentDate.trim()) {
    const { formattedDate } = calculateLastWorkingDay(documentDate);
    today = formattedDate;
  }
  const contactParts: string[] = [];
  if (profile.email) contactParts.push(profile.email);
  if (profile.phone) contactParts.push(profile.phone);
  if (profile.address) contactParts.push(profile.address);
  const contactLine = contactParts.join(' • ');

  const skillsList = profile.skills && profile.skills.length > 0 
    ? profile.skills.slice(0, 4).join(', ') 
    : 'strategic leadership, analytical problem-solving, and efficient delivery';

  const recentExp = profile.experience?.[0];
  const recentRoleDesc = recentExp 
    ? `In my recent role as ${recentExp.position} at ${recentExp.company}, I demonstrated consistent value by championing strategic initiatives and driving core projects to completion.` 
    : 'Throughout my career, I have continually delivered impactful results through disciplined execution and clear communication.';

  const markdown = `**${name}**
${contactLine ? `${contactLine}\n` : ''}
${today}

Hiring Team & Talent Acquisition
**${companyName}**

**RE: Application for ${jobTitle} Position**

Dear Hiring Manager,

I am writing to express my enthusiastic interest in the ${jobTitle} role at ${companyName}. Having followed your organization's impressive accomplishments and industry reputation, I am confident that my background, domain capabilities, and dedicated work ethic make me a strong match for your team.

${recentRoleDesc} With strong capabilities in ${skillsList}, I am well-prepared to step into this position and make an immediate, positive contribution to ${companyName}'s current and future objectives.

What excites me most about this opportunity is ${companyName}'s commitment to quality and forward-thinking standards. I thrive in dynamic, high-accountability environments where collaboration, critical thinking, and disciplined delivery are prioritized.

Thank you for your time, consideration, and review of my application. I welcome the opportunity to discuss how my experience and skill set align with the needs of your team.

Sincerely,

**${name}**`;

  return cleanDocumentAsterisks(markdown);
}

export function generateAtsResignationLetter(
  profile: UserProfile, 
  companyName: string, 
  noticePeriod: string = '1 month', 
  reason?: string,
  documentDate?: string
): string {
  const name = profile.displayName || 'Employee';
  const { formattedDate, lastWorkingDay } = calculateLastWorkingDay(documentDate, noticePeriod);
  const contactParts: string[] = [];
  if (profile.email) contactParts.push(profile.email);
  if (profile.phone) contactParts.push(profile.phone);
  const contactLine = contactParts.join(' • ');

  const reasonSentence = reason && reason.trim()
    ? `This decision is made in light of ${reason.trim()}.`
    : `This decision has been made after careful consideration as I pursue the next stage of my professional journey.`;

  const markdown = `**${name}**
${contactLine ? `${contactLine}\n` : ''}
${formattedDate}

Management & Human Resources
**${companyName}**

**RE: Formal Resignation — Notice of Departure**

Dear Management Team,

Please accept this letter as formal notification that I am resigning from my position at ${companyName}. In accordance with my notice period of ${noticePeriod} starting on ${formattedDate}, my final day of employment will be ${lastWorkingDay}.

${reasonSentence}

I want to extend my sincere gratitude to ${companyName} and my colleagues for the support, guidance, and valuable experiences I have enjoyed during my tenure. I have deeply appreciated the professional growth and collaborative environment fostered here.

During my remaining time leading up to ${lastWorkingDay}, I am fully committed to ensuring a seamless, organized transition of my daily responsibilities, active projects, and documentation to my team members. Please let me know how I can best assist during this handover process.

I wish ${companyName} and the entire team continued success and prosperity in all future endeavors.

Sincerely,

**${name}**`;

  return cleanDocumentAsterisks(markdown);
}

/**
 * A plain prompt to show before building a resume when work history is thin.
 * Returns null when every role has a description. Resumes never fill the gap
 * with invented bullet points, so this tells the user what to add instead.
 */
export function workHistoryPrompt(profile: Pick<UserProfile, 'experience'> | null | undefined): string | null {
  const roles = profile?.experience || [];
  if (roles.length === 0) {
    return 'You haven\'t added any work history yet, so your resume won\'t have an experience section. Add your roles in Profile to include them.';
  }
  const missing = roles.filter(r => !(r.description || '').trim()).length;
  if (missing === 0) return null;
  return missing === 1
    ? 'One of your roles has no description, so it will show without bullet points. Add what you did in that role in Profile.'
    : `${missing} of your roles have no description, so they will show without bullet points. Add what you did in each role in Profile.`;
}
