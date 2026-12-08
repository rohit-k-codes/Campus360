import type {
  RoadmapMilestone,
  RoadmapPlan,
  RoadmapTask,
  RoadmapWeek,
  RoleDefinition,
} from '../../../shared/src/index.js';
import type { SkillMeta } from './catalog.js';

const DEFAULT_SKILL_HOURS = 12;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;

export class CycleDetectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CycleDetectedError';
  }
}

/**
 * Collects missing role skills plus any transitive missing prerequisites,
 * then orders them via Kahn's topological sort breaking ties by role weight (desc).
 */
export function topologicalSortSkills(
  targetSkills: readonly string[],
  skillMetaMap: ReadonlyMap<string, SkillMeta>,
  skillWeights: ReadonlyMap<string, number>,
  knownSkills: ReadonlySet<string> = new Set(),
): string[] {
  const nodes = new Set<string>();
  const queueToCollect = [...targetSkills];

  while (queueToCollect.length > 0) {
    const skill = queueToCollect.shift();
    if (!skill || knownSkills.has(skill) || nodes.has(skill)) {
      continue;
    }
    nodes.add(skill);
    const meta = skillMetaMap.get(skill);
    if (meta) {
      for (const prereq of meta.prerequisites) {
        if (!knownSkills.has(prereq) && !nodes.has(prereq)) {
          queueToCollect.push(prereq);
        }
      }
    }
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const node of nodes) {
    inDegree.set(node, 0);
    dependents.set(node, []);
  }

  for (const node of nodes) {
    const prereqs = skillMetaMap.get(node)?.prerequisites ?? [];
    for (const prereq of prereqs) {
      if (nodes.has(prereq)) {
        inDegree.set(node, (inDegree.get(node) ?? 0) + 1);
        dependents.get(prereq)?.push(node);
      }
    }
  }

  const ready: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) {
      ready.push(node);
    }
  }

  const sortReady = (): void => {
    ready.sort((a, b) => {
      const wDiff = (skillWeights.get(b) ?? 1) - (skillWeights.get(a) ?? 1);
      return wDiff !== 0 ? wDiff : a.localeCompare(b);
    });
  };

  sortReady();
  const ordered: string[] = [];

  while (ready.length > 0) {
    const current = ready.shift()!;
    ordered.push(current);

    for (const dep of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(dep) ?? 0) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg === 0) {
        ready.push(dep);
      }
    }
    sortReady();
  }

  if (ordered.length !== nodes.size) {
    throw new CycleDetectedError('Cycle detected in skill prerequisite graph');
  }

  return ordered;
}

function formatYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * MS_PER_DAY);
}

export interface GenerateRoadmapInput {
  role: RoleDefinition;
  currentSkills: readonly string[];
  completedSkills: readonly string[];
  hoursPerWeek: number;
  targetDate: string;
  startDate?: Date;
  skillMetaMap: ReadonlyMap<string, SkillMeta>;
}

export function generateRoadmap(input: GenerateRoadmapInput): RoadmapPlan {
  const { role, currentSkills, completedSkills, hoursPerWeek, targetDate, skillMetaMap } = input;
  const startDate = input.startDate ?? new Date();

  const knownSet = new Set<string>([...currentSkills, ...completedSkills]);
  const weightMap = new Map<string, number>();
  const missingTargetSkills: string[] = [];

  for (const req of role.skills) {
    weightMap.set(req.skill, req.weight);
    if (!knownSet.has(req.skill)) {
      missingTargetSkills.push(req.skill);
    }
  }

  const topologicalOrder = topologicalSortSkills(
    missingTargetSkills,
    skillMetaMap,
    weightMap,
    knownSet,
  );

  const skillQueue = topologicalOrder.map((skill) => {
    const meta = skillMetaMap.get(skill);
    const totalHours = meta?.estimatedHours ?? DEFAULT_SKILL_HOURS;
    return {
      skill,
      weight: weightMap.get(skill) ?? 3,
      totalHours,
      remainingHours: totalHours,
      prerequisites: meta?.prerequisites ?? [],
    };
  });

  const totalEstimatedHours = skillQueue.reduce((acc, s) => acc + s.totalHours, 0);
  const weeks: RoadmapWeek[] = [];
  const milestones: RoadmapMilestone[] = [];

  const totalSkills = skillQueue.length;
  const halfwayIndex = Math.max(1, Math.ceil(totalSkills / 2));
  let completedInPlanCount = 0;
  let halfwayMilestoneAdded = false;

  let weekNumber = 1;
  let cursor = 0;

  while (cursor < skillQueue.length) {
    let availableHours = hoursPerWeek;
    const tasks: RoadmapTask[] = [];
    const skillsFinishedThisWeek: string[] = [];

    while (cursor < skillQueue.length && availableHours > 0) {
      const item = skillQueue.at(cursor)!;
      const allocated = Math.min(availableHours, item.remainingHours);
      item.remainingHours -= allocated;
      availableHours -= allocated;

      const isFinishing = item.remainingHours === 0;
      tasks.push({
        skill: item.skill,
        weight: item.weight,
        estimatedHours: item.totalHours,
        allocatedHoursThisWeek: allocated,
        prerequisites: item.prerequisites,
        actionItem: isFinishing
          ? `Complete practice project & quiz for ${item.skill}`
          : `Study core concepts of ${item.skill} (${allocated}h block)`,
      });

      if (isFinishing) {
        skillsFinishedThisWeek.push(item.skill);
        completedInPlanCount += 1;
        cursor += 1;
      }
    }

    const weekStart = addDays(startDate, (weekNumber - 1) * DAYS_PER_WEEK);
    const weekEnd = addDays(weekStart, DAYS_PER_WEEK - 1);

    let milestoneReached: string | undefined;
    if (!halfwayMilestoneAdded && totalSkills > 1 && completedInPlanCount >= halfwayIndex) {
      milestoneReached = 'Core Foundations Complete';
      halfwayMilestoneAdded = true;
      milestones.push({
        weekNumber,
        title: milestoneReached,
        skillsCovered: skillsFinishedThisWeek,
      });
    } else if (cursor === skillQueue.length && totalSkills > 0) {
      milestoneReached = `${role.title} Interview Ready`;
      milestones.push({
        weekNumber,
        title: milestoneReached,
        skillsCovered: skillsFinishedThisWeek,
      });
    }

    weeks.push({
      weekNumber,
      startDate: formatYmd(weekStart),
      endDate: formatYmd(weekEnd),
      totalHours: hoursPerWeek - availableHours,
      tasks,
      ...(milestoneReached ? { milestoneReached } : {}),
    });

    weekNumber += 1;
  }

  const targetMs = new Date(`${targetDate}T23:59:59Z`).getTime();
  const availableDays = Math.max(0, Math.ceil((targetMs - startDate.getTime()) / MS_PER_DAY));
  const availableWeeks = Math.floor(availableDays / DAYS_PER_WEEK);
  const feasibleWithinTarget = weeks.length === 0 || weeks.length <= Math.max(1, availableWeeks);

  return {
    roleId: role.id,
    roleTitle: role.title,
    hoursPerWeek,
    targetDate,
    totalWeeks: weeks.length,
    totalEstimatedHours,
    feasibleWithinTarget,
    topologicalOrder,
    weeks,
    milestones,
  };
}
