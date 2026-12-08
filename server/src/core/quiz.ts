import type {
  AchievementEvent,
  Difficulty,
  QuizQuestionPublic,
  RoleDefinition,
  RoleReadinessResult,
} from '../../../shared/src/index.js';
import type { QuizQuestionFull, SkillMeta } from './catalog.js';
import { computeRoleReadiness } from './scoring.js';

const STREAK_TO_LEVEL_UP = 2;
const MASTERY_STREAK_THRESHOLD = 2;

export function toPublicQuestion(q: QuizQuestionFull): QuizQuestionPublic {
  return {
    id: q.id,
    skill: q.skill,
    difficulty: q.difficulty,
    prompt: q.prompt,
    options: q.options,
  };
}

export function stepDifficultyUp(current: Difficulty): Difficulty {
  if (current === 'easy') return 'medium';
  if (current === 'medium') return 'hard';
  return 'hard';
}

export function stepDifficultyDown(current: Difficulty): Difficulty {
  if (current === 'hard') return 'medium';
  if (current === 'medium') return 'easy';
  return 'easy';
}

export function selectNextQuestion(params: {
  skill: string;
  difficulty?: Difficulty;
  askedQuestionIds: readonly string[];
  questionsBySkill: ReadonlyMap<string, readonly QuizQuestionFull[]>;
  allQuestions: readonly QuizQuestionFull[];
}): QuizQuestionPublic | null {
  const { skill, difficulty = 'easy', askedQuestionIds, questionsBySkill, allQuestions } = params;
  const askedSet = new Set(askedQuestionIds);
  const skillQuestions = questionsBySkill.get(skill) ?? [];

  const unaskedForSkill = skillQuestions.filter((q) => !askedSet.has(q.id));
  const exactDifficulty = unaskedForSkill.find((q) => q.difficulty === difficulty);
  if (exactDifficulty) {
    return toPublicQuestion(exactDifficulty);
  }
  if (unaskedForSkill.length > 0) {
    return toPublicQuestion(unaskedForSkill[0]!);
  }

  // Fallback to any unasked question in bank if skill-specific pool is exhausted
  const fallback =
    allQuestions.find((q) => !askedSet.has(q.id) && q.difficulty === difficulty) ??
    allQuestions.find((q) => !askedSet.has(q.id));

  return fallback ? toPublicQuestion(fallback) : null;
}

export interface QuizSubmissionParams {
  question: QuizQuestionFull;
  selectedIndex: number;
  currentStreak: number;
  currentDifficulty: Difficulty;
  masteredSkills: readonly string[];
  currentSkills: readonly string[];
  role: RoleDefinition;
  roadmapSkills: readonly string[];
  skillMetaMap: ReadonlyMap<string, SkillMeta>;
}

export interface QuizSubmissionResult {
  correct: boolean;
  correctIndex: number;
  explanation: string;
  nextDifficulty: Difficulty;
  nextStreak: number;
  updatedSkills: string[];
  updatedMasteredSkills: string[];
  updatedReadiness: RoleReadinessResult;
  achievements: AchievementEvent[];
}

export function evaluateQuizSubmission(params: QuizSubmissionParams): QuizSubmissionResult {
  const {
    question,
    selectedIndex,
    currentStreak,
    currentDifficulty,
    masteredSkills,
    currentSkills,
    role,
    roadmapSkills,
    skillMetaMap,
  } = params;

  const correct = selectedIndex === question.correctIndex;
  let nextStreak: number;
  let nextDifficulty: Difficulty = currentDifficulty;
  const achievements: AchievementEvent[] = [];

  if (correct) {
    nextStreak = currentStreak >= 0 ? currentStreak + 1 : 1;
    if (nextStreak >= STREAK_TO_LEVEL_UP) {
      nextDifficulty = stepDifficultyUp(currentDifficulty);
    }
  } else {
    nextStreak = currentStreak <= 0 ? currentStreak - 1 : -1;
    nextDifficulty = stepDifficultyDown(currentDifficulty);
  }

  const skillSet = new Set(currentSkills);
  const masteredSet = new Set(masteredSkills);
  const priorReadiness = computeRoleReadiness(role, currentSkills, skillMetaMap);

  const newlyMastered =
    correct &&
    !masteredSet.has(question.skill) &&
    (question.difficulty === 'hard' || nextStreak >= MASTERY_STREAK_THRESHOLD);

  if (newlyMastered) {
    masteredSet.add(question.skill);
    skillSet.add(question.skill);
    achievements.push({
      id: `ach-master-${question.skill}`,
      type: 'skill_mastered',
      title: `Skill Mastered: ${question.skill}`,
      description: `Demonstrated proficiency in ${question.skill} on adaptive assessment.`,
      skill: question.skill,
    });
  }

  if (correct && nextStreak === 3) {
    achievements.push({
      id: 'ach-streak-3',
      type: 'streak_3',
      title: '3-Question Streak!',
      description: 'Answered 3 consecutive adaptive questions correctly.',
    });
  }

  const updatedSkills = Array.from(skillSet);
  const updatedMasteredSkills = Array.from(masteredSet);
  const updatedReadiness = computeRoleReadiness(role, updatedSkills, skillMetaMap);

  if (priorReadiness.readinessScore < 80 && updatedReadiness.readinessScore >= 80) {
    achievements.push({
      id: `ach-ready-80-${role.id}`,
      type: 'readiness_80',
      title: '80%+ Role Readiness!',
      description: `Reached ${updatedReadiness.readinessScore}% readiness for ${role.title}.`,
    });
  }

  if (
    roadmapSkills.length > 0 &&
    newlyMastered &&
    roadmapSkills.every((s) => skillSet.has(s) || masteredSet.has(s))
  ) {
    achievements.push({
      id: `ach-roadmap-${role.id}`,
      type: 'roadmap_complete',
      title: 'Roadmap Complete!',
      description: `Completed all planned roadmap skills for ${role.title}.`,
    });
  }

  return {
    correct,
    correctIndex: question.correctIndex,
    explanation: question.explanation,
    nextDifficulty,
    nextStreak,
    updatedSkills,
    updatedMasteredSkills,
    updatedReadiness,
    achievements,
  };
}
