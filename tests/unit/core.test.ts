import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../../server/src/core/catalog.js';
import {
  extractSkillsFromResume,
  normalizeSkill,
  normalizeSkills,
} from '../../server/src/core/normalizer.js';
import { computeRoleReadiness, rankRolesForUser } from '../../server/src/core/scoring.js';
import {
  CycleDetectedError,
  generateRoadmap,
  topologicalSortSkills,
} from '../../server/src/core/roadmap.js';
import { evaluateQuizSubmission, selectNextQuestion } from '../../server/src/core/quiz.js';
import {
  aggregateCohortAnalytics,
  generateDemoCohort,
  parseCohortCsv,
  sanitizeCsvCell,
} from '../../server/src/core/analytics.js';

describe('Core deterministic engine', () => {
  const catalog = loadCatalog();

  describe('Skill normalizer & extractor', () => {
    it('normalizes case, whitespace, and aliases and deduplicates', () => {
      expect(normalizeSkill('  JS  ', catalog.aliasToCanonicalMap)).toBe('javascript');
      expect(normalizeSkill('Postgres', catalog.aliasToCanonicalMap)).toBe('sql');
      expect(normalizeSkill('ML', catalog.aliasToCanonicalMap)).toBe('machine learning');

      const result = normalizeSkills(
        ['js', 'JavaScript', '  postgres ', 'SQL', 'k8s'],
        catalog.aliasToCanonicalMap,
      );
      expect(result).toEqual(['javascript', 'sql', 'kubernetes']);
    });

    it('extracts skills from resume text without partial-word false positives', () => {
      const resume =
        'Built REST APIs with Node.js and PostgreSQL. Used ReactJS, TypeScript, and Docker. Familiar with Git.';
      const { extractedSkills } = extractSkillsFromResume(resume, catalog.aliasToCanonicalMap);
      expect(extractedSkills).toEqual(
        expect.arrayContaining([
          'rest apis',
          'node.js',
          'sql',
          'react',
          'typescript',
          'docker',
          'git',
        ]),
      );
    });
  });

  describe('Role scoring & ranking', () => {
    it('computes weighted readiness score 0-100 and explainable why string', () => {
      const backendRole = catalog.rolesMap.get('backend-engineer')!;
      const result = computeRoleReadiness(
        backendRole,
        ['data structures & algorithms', 'sql', 'git'],
        catalog.skillMetaMap,
      );
      expect(result.readinessScore).toBeGreaterThan(0);
      expect(result.readinessScore).toBeLessThan(100);
      expect(result.matchedSkills.map((s) => s.skill)).toContain('sql');
      expect(result.missingSkills[0]!.weight).toBeGreaterThanOrEqual(
        result.missingSkills[result.missingSkills.length - 1]!.weight,
      );
      expect(result.explanation).toContain('Backend Software Engineer');
    });

    it('ranks best-fit roles descending by readiness', () => {
      const ranked = rankRolesForUser(
        catalog.roles,
        ['python', 'pandas & numpy', 'statistics', 'machine learning'],
        catalog.skillMetaMap,
      );
      expect(ranked[0]!.roleId).toBe('ml-engineer');
    });
  });

  describe('Topological sort & roadmap generator', () => {
    it('orders prerequisites before dependents', () => {
      const weights = new Map([
        ['deep learning', 8],
        ['machine learning', 10],
        ['python', 9],
      ]);
      const order = topologicalSortSkills(['deep learning'], catalog.skillMetaMap, weights);
      expect(order.indexOf('python')).toBeLessThan(order.indexOf('machine learning'));
      expect(order.indexOf('machine learning')).toBeLessThan(order.indexOf('deep learning'));
    });

    it('detects and rejects cycles in prerequisite graph', () => {
      const cyclicMeta = new Map([
        ['a', { name: 'a', estimatedHours: 5, prerequisites: ['b'] }],
        ['b', { name: 'b', estimatedHours: 5, prerequisites: ['a'] }],
      ]);
      expect(() => topologicalSortSkills(['a'], cyclicMeta, new Map())).toThrow(CycleDetectedError);
    });

    it('builds a week-by-week roadmap with milestones', () => {
      const role = catalog.rolesMap.get('data-analyst')!;
      const plan = generateRoadmap({
        role,
        currentSkills: ['excel & spreadsheets'],
        completedSkills: [],
        hoursPerWeek: 15,
        targetDate: '2027-06-01',
        startDate: new Date('2026-12-07T00:00:00Z'),
        skillMetaMap: catalog.skillMetaMap,
      });
      expect(plan.totalWeeks).toBeGreaterThan(0);
      expect(plan.milestones.length).toBeGreaterThan(0);
      expect(plan.weeks[0]!.totalHours).toBeLessThanOrEqual(15);
    });
  });

  describe('Adaptive quiz engine', () => {
    it('steps difficulty up on streak and emits skill mastery achievement', () => {
      const role = catalog.rolesMap.get('backend-engineer')!;
      const q = selectNextQuestion({
        skill: 'sql',
        difficulty: 'easy',
        askedQuestionIds: [],
        questionsBySkill: catalog.questionsBySkill,
        allQuestions: catalog.questions,
      });
      expect(q).not.toBeNull();
      const fullQ = catalog.questionsById.get(q!.id)!;

      const res = evaluateQuizSubmission({
        question: fullQ,
        selectedIndex: fullQ.correctIndex,
        currentStreak: 1,
        currentDifficulty: 'easy',
        masteredSkills: [],
        currentSkills: ['git'],
        role,
        roadmapSkills: ['sql'],
        skillMetaMap: catalog.skillMetaMap,
      });

      expect(res.correct).toBe(true);
      expect(res.nextDifficulty).toBe('medium');
      expect(res.nextStreak).toBe(2);
      expect(res.updatedMasteredSkills).toContain('sql');
      expect(res.achievements.some((a) => a.type === 'skill_mastered')).toBe(true);
      expect(res.achievements.some((a) => a.type === 'roadmap_complete')).toBe(true);
    });

    it('steps difficulty down on incorrect answer', () => {
      const role = catalog.rolesMap.get('backend-engineer')!;
      const fullQ = catalog.questions.find((q) => q.difficulty === 'hard')!;
      const wrongIndex = (fullQ.correctIndex + 1) % fullQ.options.length;

      const res = evaluateQuizSubmission({
        question: fullQ,
        selectedIndex: wrongIndex,
        currentStreak: 2,
        currentDifficulty: 'hard',
        masteredSkills: [],
        currentSkills: [],
        role,
        roadmapSkills: [],
        skillMetaMap: catalog.skillMetaMap,
      });

      expect(res.correct).toBe(false);
      expect(res.nextDifficulty).toBe('medium');
      expect(res.nextStreak).toBe(-1);
    });
  });

  describe('Officer analytics & CSV hardening', () => {
    it('neutralizes formula injection characters in CSV cells', () => {
      expect(sanitizeCsvCell('=CMD("calc")')).toBe('\'=CMD("calc")');
      expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
      expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
      expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
      expect(sanitizeCsvCell('sql')).toBe('sql');
    });

    it('parses valid CSV rows, ignores unknown roles, and aggregates cohort analytics', () => {
      const csv = [
        'name,email,target_role,skills,week',
        'Alice,alice@campus.edu,backend-engineer,"sql;node.js;git",2',
        'Bob,bob@campus.edu,frontend-engineer,"js;react;html",3',
        'Invalid,x@campus.edu,unknown-role,"sql",1',
      ].join('\n');

      const parsed = parseCohortCsv(csv, catalog.rolesMap, catalog.aliasToCanonicalMap);
      expect(parsed.records).toHaveLength(2);
      expect(parsed.warnings.length).toBeGreaterThan(0);

      const analytics = aggregateCohortAnalytics(
        parsed.records,
        catalog.rolesMap,
        catalog.skillMetaMap,
        'csv',
        parsed.warnings,
      );
      expect(analytics.totalStudents).toBe(2);
      expect(analytics.topSkillGaps.length).toBeGreaterThan(0);
    });

    it('generates deterministic demo cohort analytics', () => {
      const demo = generateDemoCohort(catalog.roles);
      expect(demo).toHaveLength(60);
      const analytics = aggregateCohortAnalytics(
        demo,
        catalog.rolesMap,
        catalog.skillMetaMap,
        'demo',
      );
      expect(analytics.totalStudents).toBe(60);
      expect(analytics.averageReadinessByRole).toHaveLength(10);
    });
  });
});
