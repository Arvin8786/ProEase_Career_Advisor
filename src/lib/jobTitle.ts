/**
 * Finds the job title in a pasted job advert: a "Job Title:" style label
 * first, otherwise a short first line such as "Senior Logistics Executive".
 * Returns '' when the advert does not show one.
 */
export function guessJobTitle(jobDescription: string): string {
  const text = jobDescription || '';
  const labelled = text.match(/(?:^|\n)\s*(?:position|role|job title|title|jawatan)\s*[:\-–]\s*([^\n\r]{2,80})/i);
  if (labelled) return clean(labelled[1]);
  const firstLine = text.split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
  const words = firstLine.split(/\s+/);
  if (
    firstLine &&
    words.length <= 8 &&
    firstLine.length <= 70 &&
    !/[.!?]$/.test(firstLine) &&
    !/^(about|we|our|job description|description|responsibilities|requirements|company|overview)\b/i.test(firstLine)
  ) {
    return clean(firstLine);
  }
  return '';
}

function clean(title: string): string {
  return title
    .replace(/^[#*\s-]+/, '')
    .replace(/\s*[|(].*$/, '')
    .replace(/[*_]+/g, '')
    .trim();
}
