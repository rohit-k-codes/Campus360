import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Difficulty, RoleDefinition } from '../../../shared/src/index.js';

export interface SkillMeta {
  name: string;
  estimatedHours: number;
  prerequisites: string[];
}

export interface QuizQuestionFull {
  id: string;
  skill: string;
  difficulty: Difficulty;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface RawSkillsFile {
  skills: SkillMeta[];
  aliases: Record<string, string>;
}

export interface StaticCatalog {
  skills: SkillMeta[];
  canonicalSkillsSet: Set<string>;
  aliasToCanonicalMap: Map<string, string>;
  skillMetaMap: Map<string, SkillMeta>;
  roles: RoleDefinition[];
  rolesMap: Map<string, RoleDefinition>;
  questions: QuizQuestionFull[];
  questionsById: Map<string, QuizQuestionFull>;
  questionsBySkill: Map<string, QuizQuestionFull[]>;
}

let cachedCatalog: StaticCatalog | null = null;

function resolveDataDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateInSrc = path.resolve(currentDir, '../data');
  if (fs.existsSync(candidateInSrc)) {
    return candidateInSrc;
  }
  // When running compiled JS from dist/server/server/src/core
  return path.resolve(process.cwd(), 'server/src/data');
}

function readCatalogJson<T>(filename: 'skills.json' | 'roles.json' | 'questions.json'): T {
  const filePath = path.join(resolveDataDir(), filename);
  // Only the static catalog filenames above are read from the resolved repository data directory.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

export function loadCatalog(): StaticCatalog {
  if (cachedCatalog) {
    return cachedCatalog;
  }

  const rawSkills = readCatalogJson<RawSkillsFile>('skills.json');
  const roles = readCatalogJson<RoleDefinition[]>('roles.json');
  const questions = readCatalogJson<QuizQuestionFull[]>('questions.json');

  const canonicalSkillsSet = new Set<string>();
  const aliasToCanonicalMap = new Map<string, string>();
  const skillMetaMap = new Map<string, SkillMeta>();

  for (const skill of rawSkills.skills) {
    const normalized = skill.name.trim().toLowerCase();
    canonicalSkillsSet.add(normalized);
    aliasToCanonicalMap.set(normalized, normalized);
    skillMetaMap.set(normalized, {
      name: normalized,
      estimatedHours: skill.estimatedHours,
      prerequisites: skill.prerequisites.map((p) => p.trim().toLowerCase()),
    });
  }

  for (const [alias, target] of Object.entries(rawSkills.aliases)) {
    const normAlias = alias.trim().toLowerCase();
    const normTarget = target.trim().toLowerCase();
    if (canonicalSkillsSet.has(normTarget)) {
      aliasToCanonicalMap.set(normAlias, normTarget);
    }
  }

  const rolesMap = new Map<string, RoleDefinition>();
  for (const role of roles) {
    rolesMap.set(role.id, role);
  }

  const questionsById = new Map<string, QuizQuestionFull>();
  const questionsBySkill = new Map<string, QuizQuestionFull[]>();
  for (const q of questions) {
    const normSkill =
      aliasToCanonicalMap.get(q.skill.trim().toLowerCase()) ?? q.skill.toLowerCase();
    const normalizedQuestion: QuizQuestionFull = { ...q, skill: normSkill };
    questionsById.set(q.id, normalizedQuestion);
    const list = questionsBySkill.get(normSkill) ?? [];
    list.push(normalizedQuestion);
    questionsBySkill.set(normSkill, list);
  }

  cachedCatalog = {
    skills: rawSkills.skills,
    canonicalSkillsSet,
    aliasToCanonicalMap,
    skillMetaMap,
    roles,
    rolesMap,
    questions,
    questionsById,
    questionsBySkill,
  };

  return cachedCatalog;
}

export function resetCatalogCacheForTests(): void {
  cachedCatalog = null;
}
