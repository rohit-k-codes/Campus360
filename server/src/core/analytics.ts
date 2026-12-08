import {
  MAX_CSV_COLS,
  MAX_CSV_ROWS,
  type CohortAnalytics,
  type RoleDefinition,
} from '../../../shared/src/index.js';
import type { SkillMeta } from './catalog.js';
import { normalizeSkills } from './normalizer.js';
import { computeRoleReadiness } from './scoring.js';

export interface CohortRecord {
  targetRoleId: string;
  skills: string[];
  weekNumber: number;
}

const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) on untrusted CSV cells.
 */
export function sanitizeCsvCell(cell: string): string {
  const trimmed = cell.trim();
  if (FORMULA_PREFIX_PATTERN.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charAt(i);
    if (ch === '"') {
      if (inQuotes && line.charAt(i + 1) === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

export interface ParsedCohortCsv {
  records: CohortRecord[];
  warnings: string[];
}

/**
 * Parses an anonymized cohort CSV in memory.
 * Expected columns (case-insensitive): target_role (or role), skills (semicolon or pipe separated), week (optional).
 * Any name/email columns are ignored to enforce anonymization by default.
 */
export function parseCohortCsv(
  csvContent: string,
  rolesMap: ReadonlyMap<string, RoleDefinition>,
  aliasMap: ReadonlyMap<string, string>,
): ParsedCohortCsv {
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { records: [], warnings: ['CSV must include a header row and at least one data row.'] };
  }

  const warnings: string[] = [];
  const headerCells = splitCsvLine(lines[0]!).map((h) => sanitizeCsvCell(h).toLowerCase());
  if (headerCells.length > MAX_CSV_COLS) {
    throw new Error(`CSV exceeds maximum allowed ${MAX_CSV_COLS} columns`);
  }

  const roleColIdx = headerCells.findIndex((h) =>
    ['target_role', 'role', 'role_id', 'targetrole'].includes(h),
  );
  const skillsColIdx = headerCells.findIndex((h) => ['skills', 'skill_list'].includes(h));
  const weekColIdx = headerCells.findIndex((h) => ['week', 'week_number'].includes(h));

  if (roleColIdx === -1 || skillsColIdx === -1) {
    return {
      records: [],
      warnings: ['CSV header must contain `target_role` and `skills` columns.'],
    };
  }

  const dataLines = lines.slice(1, MAX_CSV_ROWS + 1);
  if (lines.length - 1 > MAX_CSV_ROWS) {
    warnings.push(`CSV truncated to maximum ${MAX_CSV_ROWS} rows.`);
  }

  const records: CohortRecord[] = [];
  let skippedRows = 0;

  for (const line of dataLines) {
    const rawCells = splitCsvLine(line);
    if (rawCells.length > MAX_CSV_COLS) {
      skippedRows += 1;
      continue;
    }

    const rawRole = sanitizeCsvCell(rawCells.at(roleColIdx) ?? '').toLowerCase();
    const rawSkillsCell = sanitizeCsvCell(rawCells.at(skillsColIdx) ?? '');
    const rawWeek = weekColIdx >= 0 ? sanitizeCsvCell(rawCells.at(weekColIdx) ?? '') : '1';

    if (!rolesMap.has(rawRole)) {
      skippedRows += 1;
      continue;
    }

    const splitSkills = rawSkillsCell
      .split(/[;|]/)
      .map((s) => sanitizeCsvCell(s))
      .filter((s) => s.length > 0);
    const normalizedSkills = normalizeSkills(splitSkills, aliasMap);

    const parsedWeek = Number.parseInt(rawWeek, 10);
    const weekNumber =
      Number.isFinite(parsedWeek) && parsedWeek >= 1 && parsedWeek <= 24 ? parsedWeek : 1;

    records.push({
      targetRoleId: rawRole,
      skills: normalizedSkills,
      weekNumber,
    });
  }

  if (skippedRows > 0) {
    warnings.push(`${skippedRows} row(s) skipped due to unknown role ID or column limit.`);
  }

  return { records, warnings };
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDemoCohort(
  roles: readonly RoleDefinition[],
  seed = 3602026,
): CohortRecord[] {
  const rand = createMulberry32(seed);
  const records: CohortRecord[] = [];
  const totalDemoStudents = 60;

  for (let i = 0; i < totalDemoStudents; i += 1) {
    const role = roles[i % roles.length]!;
    const weekNumber = (i % 6) + 1;
    // Later weeks tend to have slightly higher skill coverage
    const baseProbability = Math.min(0.88, 0.32 + weekNumber * 0.08);
    const skills: string[] = [];

    for (const req of role.skills) {
      if (rand() < baseProbability) {
        skills.push(req.skill);
      }
    }

    records.push({
      targetRoleId: role.id,
      skills,
      weekNumber,
    });
  }

  return records;
}

export function aggregateCohortAnalytics(
  records: readonly CohortRecord[],
  rolesMap: ReadonlyMap<string, RoleDefinition>,
  skillMetaMap: ReadonlyMap<string, SkillMeta>,
  source: 'demo' | 'csv',
  warnings: string[] = [],
): CohortAnalytics {
  if (records.length === 0) {
    return {
      totalStudents: 0,
      averageReadinessOverall: 0,
      averageReadinessByRole: [],
      topSkillGaps: [],
      readinessDistribution: [
        { bucket: '0-24%', count: 0 },
        { bucket: '25-49%', count: 0 },
        { bucket: '50-74%', count: 0 },
        { bucket: '75-100%', count: 0 },
      ],
      progressTrend: [],
      source,
      warnings,
    };
  }

  const roleAgg = new Map<string, { title: string; sum: number; count: number }>();
  const gapCounts = new Map<string, number>();
  const weekAgg = new Map<number, { sum: number; count: number }>();
  const buckets = [0, 0, 0, 0];
  let totalReadinessSum = 0;

  for (const record of records) {
    const role = rolesMap.get(record.targetRoleId);
    if (!role) continue;

    const readiness = computeRoleReadiness(role, record.skills, skillMetaMap);
    totalReadinessSum += readiness.readinessScore;

    const roleEntry = roleAgg.get(role.id) ?? { title: role.title, sum: 0, count: 0 };
    roleEntry.sum += readiness.readinessScore;
    roleEntry.count += 1;
    roleAgg.set(role.id, roleEntry);

    for (const missing of readiness.missingSkills) {
      gapCounts.set(missing.skill, (gapCounts.get(missing.skill) ?? 0) + 1);
    }

    if (readiness.readinessScore < 25) buckets[0]! += 1;
    else if (readiness.readinessScore < 50) buckets[1]! += 1;
    else if (readiness.readinessScore < 75) buckets[2]! += 1;
    else buckets[3]! += 1;

    const wk = weekAgg.get(record.weekNumber) ?? { sum: 0, count: 0 };
    wk.sum += readiness.readinessScore;
    wk.count += 1;
    weekAgg.set(record.weekNumber, wk);
  }

  const totalStudents = records.length;
  const averageReadinessOverall = Math.round(totalReadinessSum / totalStudents);

  const averageReadinessByRole = Array.from(roleAgg.entries())
    .map(([roleId, stats]) => ({
      roleId,
      roleTitle: stats.title,
      studentCount: stats.count,
      avgReadiness: Math.round(stats.sum / stats.count),
    }))
    .sort((a, b) => b.avgReadiness - a.avgReadiness);

  const topSkillGaps = Array.from(gapCounts.entries())
    .map(([skill, missingCount]) => ({
      skill,
      missingCount,
      percentageMissing: Math.round((missingCount / totalStudents) * 100),
    }))
    .sort((a, b) => b.missingCount - a.missingCount || a.skill.localeCompare(b.skill))
    .slice(0, 10);

  const readinessDistribution = [
    { bucket: '0-24%', count: buckets[0]! },
    { bucket: '25-49%', count: buckets[1]! },
    { bucket: '50-74%', count: buckets[2]! },
    { bucket: '75-100%', count: buckets[3]! },
  ];

  const progressTrend = Array.from(weekAgg.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([weekNum, stats]) => ({
      label: `Week ${weekNum}`,
      avgReadiness: Math.round(stats.sum / stats.count),
      sampleSize: stats.count,
    }));

  return {
    totalStudents,
    averageReadinessOverall,
    averageReadinessByRole,
    topSkillGaps,
    readinessDistribution,
    progressTrend,
    source,
    warnings,
  };
}
