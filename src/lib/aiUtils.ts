export function parseSafeJson(text: string, fallback: any = []): any {
  if (!text) return fallback;
  try {
    let clean = text.trim();
    if (clean.toLowerCase().startsWith('<!doctype') || clean.toLowerCase().startsWith('<html')) {
      console.warn("AI returned HTML instead of JSON (likely API gateway or network error). Using fallback.");
      return fallback;
    }
    // Remove markdown code fences if present
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```[a-z]*\n?/i, '').replace(/```\s*$/, '').trim();
    }
    return JSON.parse(clean);
  } catch (e) {
    // Try to extract JSON array or object using regex substring
    try {
      const firstBracket = text.indexOf('[');
      const lastBracket = text.lastIndexOf(']');
      if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
        const sub = text.substring(firstBracket, lastBracket + 1);
        return JSON.parse(sub);
      }
      const firstBrace = text.indexOf('{');
      const lastBrace = text.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        const sub = text.substring(firstBrace, lastBrace + 1);
        return JSON.parse(sub);
      }
    } catch {
      // ignore
    }
    console.warn("Failed to parse AI JSON response:", text);
    return fallback;
  }
}
