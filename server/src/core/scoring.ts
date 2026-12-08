import type {
  MatchedSkillDetail,
  MissingSkillDetail,
  RoleDefinition,
  RoleReadinessResult,
} from '../../../shared/src/index.js';
import type { SkillMeta } from './catalog.js';

const DEFAULT_SKILL_HOURS = 12;

export function computeRoleReadiness(
  role: RoleDefinition,
  normalizedUserSkills: readonly string[],
  skillMetaMap: ReadonlyMap<string, SkillMeta>,
): RoleReadinessResult {
  const userSkillSet = new Set(normalizedUserSkills);
  const matchedSkills: MatchedSkillDetail[] = [];
  const missingSkills: MissingSkillDetail[] = [];

  let matchedWeight = 0;
  let totalWeight = 0;

  for (const req of role.skills) {
    totalWeight += req.weight;
    if (userSkillSet.has(req.skill)) {
      matchedWeight += req.weight;
      matchedSkills.push({
        skill: req.skill,
        weight: req.weight,
        category: req.category,
      });
    } else {
      const meta = skillMetaMap.get(req.skill);
      missingSkills.push({
        skill: req.skill,
        weight: req.weight,
        category: req.category,
        estimatedHours: meta?.estimatedHours ?? DEFAULT_SKILL_HOURS,
        prerequisites: meta?.prerequisites ?? [],
      });
    }
  }

  matchedSkills.sort((a, b) => b.weight - a.weight || a.skill.localeCompare(b.skill));
  missingSkills.sort((a, b) => b.weight - a.weight || a.skill.localeCompare(b.skill));

  const safeTotalWeight = totalWeight > 0 ? totalWeight : 1;
  const readinessScore = Math.round((matchedWeight / safeTotalWeight) * 100);

  const explanation = buildReadinessExplanation(
    role.title,
    readinessScore,
    matchedWeight,
    safeTotalWeight,
    matchedSkills,
    missingSkills,
  );

  return {
    roleId: role.id,
    roleTitle: role.title,
    readinessScore,
    matchedWeight,
    totalWeight: safeTotalWeight,
    matchedSkills,
    missingSkills,
    explanation,
  };
}

function buildReadinessExplanation(
  roleTitle: string,
  score: number,
  matchedWeight: number,
  totalWeight: number,
  matchedSkills: readonly MatchedSkillDetail[],
  missingSkills: readonly MissingSkillDetail[],
): string {
  const topMatched = matchedSkills
    .slice(0, 3)
    .map((s) => s.skill)
    .join(', ');
  const topMissing = missingSkills
    .slice(0, 3)
    .map((s) => `${s.skill} (w=${s.weight})`)
    .join(', ');

  if (missingSkills.length === 0) {
    return `You match 100% of weighted requirements (${matchedWeight}/${totalWeight}) for ${roleTitle}.`;
  }

  const matchedPart =
    matchedSkills.length > 0
      ? `Strongest matched skills: ${topMatched}.`
      : 'No required skills matched yet.';
  const missingPart = `Highest-impact gaps to close: ${topMissing}.`;

  return `${score}% readiness for ${roleTitle} (${matchedWeight}/${totalWeight} weighted points). ${matchedPart} ${missingPart}`;
}

export function rankRolesForUser(
  roles: readonly RoleDefinition[],
  normalizedUserSkills: readonly string[],
  skillMetaMap: ReadonlyMap<string, SkillMeta>,
): RoleReadinessResult[] {
  return roles
    .map((role) => computeRoleReadiness(role, normalizedUserSkills, skillMetaMap))
    .sort((a, b) => b.readinessScore - a.readinessScore || b.matchedWeight - a.matchedWeight);
}
