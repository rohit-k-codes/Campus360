import { Router } from 'express';
import {
  AiChatBodySchema,
  AiEvaluateAnswerBodySchema,
  AiMockInterviewBodySchema,
  AiResumeFeedbackBodySchema,
  AiRoadmapExplanationBodySchema,
} from '../../../shared/src/index.js';
import type { StaticCatalog } from '../core/catalog.js';
import { normalizeSkills } from '../core/normalizer.js';
import { validateBody } from '../middleware/validate.js';
import type { GeminiService } from '../services/ai/geminiService.js';

export function createAiRouter(catalog: StaticCatalog, geminiService: GeminiService): Router {
  const router = Router();

  router.post('/resume-feedback', validateBody(AiResumeFeedbackBodySchema), async (req, res, next) => {
    try {
      const { resumeText, extractedSkills, targetRoleId } = req.body as {
        resumeText: string;
        extractedSkills: string[];
        targetRoleId: string;
      };
      const role = catalog.rolesMap.get(targetRoleId);
      if (!role) {
        res.status(404).json({
          error: { code: 'ROLE_NOT_FOUND', message: 'Target role not found' },
        });
        return;
      }

      const result = await geminiService.getResumeFeedback({
        resumeText,
        extractedSkills: normalizeSkills(extractedSkills, catalog.aliasToCanonicalMap),
        targetRole: role,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/roadmap-explanation',
    validateBody(AiRoadmapExplanationBodySchema),
    async (req, res, next) => {
      try {
        const { targetRoleId, orderedSkills, currentSkills } = req.body as {
          targetRoleId: string;
          orderedSkills: string[];
          currentSkills: string[];
        };
        const role = catalog.rolesMap.get(targetRoleId);
        if (!role) {
          res.status(404).json({
            error: { code: 'ROLE_NOT_FOUND', message: 'Target role not found' },
          });
          return;
        }

        const result = await geminiService.getRoadmapExplanation({
          targetRole: role,
          orderedSkills: normalizeSkills(orderedSkills, catalog.aliasToCanonicalMap),
          currentSkills: normalizeSkills(currentSkills, catalog.aliasToCanonicalMap),
          skillMetaMap: catalog.skillMetaMap,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/mock-interview', validateBody(AiMockInterviewBodySchema), async (req, res, next) => {
    try {
      const { targetRoleId, currentSkills, focusType } = req.body as {
        targetRoleId: string;
        currentSkills: string[];
        focusType: 'technical' | 'hr' | 'mixed';
      };
      const role = catalog.rolesMap.get(targetRoleId);
      if (!role) {
        res.status(404).json({
          error: { code: 'ROLE_NOT_FOUND', message: 'Target role not found' },
        });
        return;
      }

      const result = await geminiService.getMockInterview({
        targetRole: role,
        currentSkills: normalizeSkills(currentSkills, catalog.aliasToCanonicalMap),
        focusType,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/evaluate-answer',
    validateBody(AiEvaluateAnswerBodySchema),
    async (req, res, next) => {
      try {
        const { targetRoleId, question, answer } = req.body as {
          targetRoleId: string;
          question: string;
          answer: string;
        };
        const role = catalog.rolesMap.get(targetRoleId);
        if (!role) {
          res.status(404).json({
            error: { code: 'ROLE_NOT_FOUND', message: 'Target role not found' },
          });
          return;
        }

        const result = await geminiService.evaluateAnswer({
          targetRole: role,
          question,
          answer,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/chat', validateBody(AiChatBodySchema), async (req, res, next) => {
    try {
      const { targetRoleId, currentSkills, history, message } = req.body as {
        targetRoleId?: string;
        currentSkills: string[];
        history: Array<{ role: 'user' | 'assistant'; content: string }>;
        message: string;
      };
      const role = targetRoleId ? catalog.rolesMap.get(targetRoleId) : undefined;

      const result = await geminiService.chatWithCareerAssistant({
        targetRole: role,
        currentSkills: normalizeSkills(currentSkills, catalog.aliasToCanonicalMap),
        history,
        message,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
