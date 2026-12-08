import express, { Router } from 'express';
import { AnalyzeCsvBodySchema } from '../../../shared/src/index.js';
import {
  aggregateCohortAnalytics,
  generateDemoCohort,
  parseCohortCsv,
} from '../core/analytics.js';
import type { StaticCatalog } from '../core/catalog.js';
import { validateBody } from '../middleware/validate.js';

export function createOfficerRouter(catalog: StaticCatalog): Router {
  const router = Router();

  router.get('/demo-cohort', (_req, res) => {
    const records = generateDemoCohort(catalog.roles);
    const analytics = aggregateCohortAnalytics(
      records,
      catalog.rolesMap,
      catalog.skillMetaMap,
      'demo',
    );
    res.json(analytics);
  });

  router.post(
    '/analyze-csv',
    express.json({ limit: '600kb', type: 'application/json' }),
    validateBody(AnalyzeCsvBodySchema),
    (req, res) => {
      const { csvContent } = req.body as { csvContent: string };
      const parsed = parseCohortCsv(csvContent, catalog.rolesMap, catalog.aliasToCanonicalMap);
      const analytics = aggregateCohortAnalytics(
        parsed.records,
        catalog.rolesMap,
        catalog.skillMetaMap,
        'csv',
        parsed.warnings,
      );
      res.json(analytics);
    },
  );

  return router;
}
