import { MAX_RESUME_CHARS } from '../../../shared/src/index.js';

export function normalizeSkill(
  rawSkill: string,
  aliasToCanonicalMap: ReadonlyMap<string, string>,
): string {
  const cleaned = rawSkill.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) {
    return '';
  }
  return aliasToCanonicalMap.get(cleaned) ?? cleaned;
}

export function normalizeSkills(
  rawSkills: readonly string[],
  aliasToCanonicalMap: ReadonlyMap<string, string>,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawSkills) {
    const normalized = normalizeSkill(raw, aliasToCanonicalMap);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface ResumeExtractionResult {
  extractedSkills: string[];
  matchedAliasesCount: number;
}

/**
 * Extracts canonical skills from plain-text resume content in O(K) over the known
 * dictionary/alias map using safe boundary matching.
 */
export function extractSkillsFromResume(
  resumeText: string,
  aliasToCanonicalMap: ReadonlyMap<string, string>,
): ResumeExtractionResult {
  const boundedText = resumeText.slice(0, MAX_RESUME_CHARS).toLowerCase();
  const normalizedText = boundedText.replace(/\s+/g, ' ');
  const foundCanonical = new Set<string>();
  let matchedAliasesCount = 0;

  for (const [alias, canonical] of aliasToCanonicalMap.entries()) {
    if (!alias) continue;
    const escaped = escapeRegExp(alias);
    // Use non-alphanumeric boundaries; allow trailing period when followed by space or end of text
    // alias is escaped above and originates only from the static skill catalog.
    // eslint-disable-next-line security/detect-non-literal-regexp
    const pattern = new RegExp(`(?:^|[^a-z0-9+#.])${escaped}(?:$|[^a-z0-9+#.]|\\.(?=\\s|$))`, 'i');
    if (pattern.test(normalizedText)) {
      matchedAliasesCount += 1;
      foundCanonical.add(canonical);
    }
  }

  return {
    extractedSkills: Array.from(foundCanonical),
    matchedAliasesCount,
  };
}
