import { Router } from 'express';
import {
  AnalyzeRolesBodySchema,
  ExtractSkillsBodySchema,
  GenerateRoadmapBodySchema,
  ImportProgressBodySchema,
  QuizNextBodySchema,
  QuizSubmitBodySchema,
} from '../../../shared/src/index.js';
import type { StaticCatalog } from '../core/catalog.js';
import { extractSkillsFromResume, normalizeSkill, normalizeSkills } from '../core/normalizer.js';
import { evaluateQuizSubmission, selectNextQuestion } from '../core/quiz.js';
import { generateRoadmap } from '../core/roadmap.js';
import { computeRoleReadiness, rankRolesForUser } from '../core/scoring.js';
import { validateBody } from '../middleware/validate.js';

export function createCoreRouter(catalog: StaticCatalog): Router {
  const router = Router();

  router.get('/roles', (_req, res) => {
    res.json({
      roles: catalog.roles,
      skills: catalog.skills,
    });
  });

  router.post('/extract-skills', validateBody(ExtractSkillsBodySchema), (req, res) => {
    const { resumeText, manualSkills } = req.body as {
      resumeText: string;
      manualSkills: string[];
    };

    const extracted = extractSkillsFromResume(resumeText, catalog.aliasToCanonicalMap);
    const normalizedSkills = normalizeSkills(
      [...extracted.extractedSkills, ...manualSkills],
      catalog.aliasToCanonicalMap,
    );

    res.json({
      extractedSkills: extracted.extractedSkills,
      normalizedSkills,
      matchedAliasesCount: extracted.matchedAliasesCount,
    });
  });

  router.post('/analyze', validateBody(AnalyzeRolesBodySchema), (req, res) => {
    const { skills, targetRoleId } = req.body as {
      skills: string[];
      targetRoleId?: string;
    };

    const normalized = normalizeSkills(skills, catalog.aliasToCanonicalMap);
    const roleReadiness = rankRolesForUser(catalog.roles, normalized, catalog.skillMetaMap);
    const bestFitRoles = roleReadiness.slice(0, 3);
    const selectedRoleAnalysis = targetRoleId
      ? (roleReadiness.find((r) => r.roleId === targetRoleId) ?? null)
      : (roleReadiness[0] ?? null);

    res.json({
      normalizedSkills: normalized,
      roleReadiness,
      bestFitRoles,
      selectedRoleAnalysis,
    });
  });

  router.post('/roadmap', validateBody(GenerateRoadmapBodySchema), (req, res) => {
    const { targetRoleId, currentSkills, hoursPerWeek, targetDate, completedSkills } = req.body as {
      targetRoleId: string;
      currentSkills: string[];
      hoursPerWeek: number;
      targetDate: string;
      completedSkills: string[];
    };

    const role = catalog.rolesMap.get(targetRoleId);
    if (!role) {
      res.status(404).json({
        error: { code: 'ROLE_NOT_FOUND', message: 'Selected target role does not exist' },
      });
      return;
    }

    const normCurrent = normalizeSkills(currentSkills, catalog.aliasToCanonicalMap);
    const normCompleted = normalizeSkills(completedSkills, catalog.aliasToCanonicalMap);

    const plan = generateRoadmap({
      role,
      currentSkills: normCurrent,
      completedSkills: normCompleted,
      hoursPerWeek,
      targetDate,
      skillMetaMap: catalog.skillMetaMap,
    });

    res.json(plan);
  });

  router.post('/quiz/next', validateBody(QuizNextBodySchema), (req, res) => {
    const { skill, difficulty, askedQuestionIds } = req.body as {
      skill: string;
      difficulty?: 'easy' | 'medium' | 'hard';
      askedQuestionIds: string[];
    };

    const normSkill = normalizeSkill(skill, catalog.aliasToCanonicalMap);
    const question = selectNextQuestion({
      skill: normSkill,
      difficulty,
      askedQuestionIds,
      questionsBySkill: catalog.questionsBySkill,
      allQuestions: catalog.questions,
    });

    res.json({ question });
  });

  router.post('/quiz/submit', validateBody(QuizSubmitBodySchema), (req, res) => {
    const body = req.body as {
      questionId: string;
      selectedIndex: number;
      currentStreak: number;
      currentDifficulty: 'easy' | 'medium' | 'hard';
      masteredSkills: string[];
      currentSkills: string[];
      targetRoleId: string;
      roadmapSkills: string[];
    };

    const question = catalog.questionsById.get(body.questionId);
    if (!question) {
      res.status(404).json({
        error: { code: 'QUESTION_NOT_FOUND', message: 'Quiz question not found' },
      });
      return;
    }

    const role = catalog.rolesMap.get(body.targetRoleId);
    if (!role) {
      res.status(404).json({
        error: { code: 'ROLE_NOT_FOUND', message: 'Selected target role does not exist' },
      });
      return;
    }

    const result = evaluateQuizSubmission({
      question,
      selectedIndex: body.selectedIndex,
      currentStreak: body.currentStreak,
      currentDifficulty: body.currentDifficulty,
      masteredSkills: normalizeSkills(body.masteredSkills, catalog.aliasToCanonicalMap),
      currentSkills: normalizeSkills(body.currentSkills, catalog.aliasToCanonicalMap),
      role,
      roadmapSkills: normalizeSkills(body.roadmapSkills, catalog.aliasToCanonicalMap),
      skillMetaMap: catalog.skillMetaMap,
    });

    res.json(result);
  });

  router.post('/progress/import', validateBody(ImportProgressBodySchema), (req, res) => {
    const imported = req.body as {
      targetRoleId: string;
      resumeText: string;
      manualSkills: string[];
      completedSkills: string[];
      masteredSkills: string[];
      hoursPerWeek: number;
      targetDate: string;
      quizStats: {
        totalAnswered: number;
        totalCorrect: number;
        currentStreak: number;
        currentDifficulty: 'easy' | 'medium' | 'hard';
        askedQuestionIds: string[];
      };
    };

    const role = catalog.rolesMap.get(imported.targetRoleId) ?? catalog.roles[0]!;
    const extracted = imported.resumeText
      ? extractSkillsFromResume(imported.resumeText, catalog.aliasToCanonicalMap).extractedSkills
      : [];

    const manualSkills = normalizeSkills(imported.manualSkills, catalog.aliasToCanonicalMap);
    const completedSkills = normalizeSkills(imported.completedSkills, catalog.aliasToCanonicalMap);
    const masteredSkills = normalizeSkills(imported.masteredSkills, catalog.aliasToCanonicalMap);

    const allKnownSkills = normalizeSkills(
      [...extracted, ...manualSkills, ...completedSkills, ...masteredSkills],
      catalog.aliasToCanonicalMap,
    );

    const readiness = computeRoleReadiness(role, allKnownSkills, catalog.skillMetaMap);
    const roadmap = generateRoadmap({
      role,
      currentSkills: allKnownSkills,
      completedSkills,
      hoursPerWeek: imported.hoursPerWeek,
      targetDate: imported.targetDate,
      skillMetaMap: catalog.skillMetaMap,
    });

    res.json({
      recomputed: true,
      targetRoleId: role.id,
      resumeText: imported.resumeText,
      manualSkills,
      completedSkills,
      masteredSkills,
      allKnownSkills,
      hoursPerWeek: imported.hoursPerWeek,
      targetDate: imported.targetDate,
      quizStats: imported.quizStats,
      readiness,
      roadmap,
    });
  });

  return router;
}
