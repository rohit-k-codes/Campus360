import { z } from 'zod';

export const MAX_RESUME_CHARS = 20_000;
export const MAX_SKILLS_COUNT = 150;
export const MAX_SKILL_NAME_CHARS = 60;
export const MAX_CHAT_HISTORY_TURNS = 10;
export const MAX_CHAT_MESSAGE_CHARS = 1_500;
export const MAX_EMAIL_RECIPIENTS = 50;
export const MAX_CSV_BYTES = 512_000;
export const MAX_CSV_ROWS = 1_000;
export const MAX_CSV_COLS = 20;

export const UserRoleSchema = z.enum(['student', 'officer']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const DifficultySchema = z.enum(['easy', 'medium', 'hard']);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const SkillCategorySchema = z.enum(['core', 'supporting', 'bonus']);
export type SkillCategory = z.infer<typeof SkillCategorySchema>;

export const RoleSkillRequirementSchema = z
  .object({
    skill: z.string().min(1).max(MAX_SKILL_NAME_CHARS),
    weight: z.number().int().min(1).max(10),
    category: SkillCategorySchema,
  })
  .strict();
export type RoleSkillRequirement = z.infer<typeof RoleSkillRequirementSchema>;

export const RoleDefinitionSchema = z
  .object({
    id: z.string().min(1).max(64),
    title: z.string().min(1).max(100),
    category: z.string().min(1).max(64),
    description: z.string().min(1).max(500),
    skills: z.array(RoleSkillRequirementSchema).min(1),
  })
  .strict();
export type RoleDefinition = z.infer<typeof RoleDefinitionSchema>;

export const MatchedSkillDetailSchema = z
  .object({
    skill: z.string(),
    weight: z.number(),
    category: SkillCategorySchema,
  })
  .strict();
export type MatchedSkillDetail = z.infer<typeof MatchedSkillDetailSchema>;

export const MissingSkillDetailSchema = z
  .object({
    skill: z.string(),
    weight: z.number(),
    category: SkillCategorySchema,
    estimatedHours: z.number(),
    prerequisites: z.array(z.string()),
  })
  .strict();
export type MissingSkillDetail = z.infer<typeof MissingSkillDetailSchema>;

export const RoleReadinessResultSchema = z
  .object({
    roleId: z.string(),
    roleTitle: z.string(),
    readinessScore: z.number().min(0).max(100),
    matchedWeight: z.number().min(0),
    totalWeight: z.number().min(1),
    matchedSkills: z.array(MatchedSkillDetailSchema),
    missingSkills: z.array(MissingSkillDetailSchema),
    explanation: z.string(),
  })
  .strict();
export type RoleReadinessResult = z.infer<typeof RoleReadinessResultSchema>;

export const RoadmapTaskSchema = z
  .object({
    skill: z.string(),
    weight: z.number(),
    estimatedHours: z.number(),
    allocatedHoursThisWeek: z.number(),
    prerequisites: z.array(z.string()),
    actionItem: z.string(),
  })
  .strict();
export type RoadmapTask = z.infer<typeof RoadmapTaskSchema>;

export const RoadmapWeekSchema = z
  .object({
    weekNumber: z.number().int().min(1),
    startDate: z.string(),
    endDate: z.string(),
    totalHours: z.number(),
    tasks: z.array(RoadmapTaskSchema),
    milestoneReached: z.string().optional(),
  })
  .strict();
export type RoadmapWeek = z.infer<typeof RoadmapWeekSchema>;

export const RoadmapMilestoneSchema = z
  .object({
    weekNumber: z.number().int().min(1),
    title: z.string(),
    skillsCovered: z.array(z.string()),
  })
  .strict();
export type RoadmapMilestone = z.infer<typeof RoadmapMilestoneSchema>;

export const RoadmapPlanSchema = z
  .object({
    roleId: z.string(),
    roleTitle: z.string(),
    hoursPerWeek: z.number(),
    targetDate: z.string(),
    totalWeeks: z.number().int().min(0),
    totalEstimatedHours: z.number().min(0),
    feasibleWithinTarget: z.boolean(),
    topologicalOrder: z.array(z.string()),
    weeks: z.array(RoadmapWeekSchema),
    milestones: z.array(RoadmapMilestoneSchema),
  })
  .strict();
export type RoadmapPlan = z.infer<typeof RoadmapPlanSchema>;

export const QuizQuestionPublicSchema = z
  .object({
    id: z.string(),
    skill: z.string(),
    difficulty: DifficultySchema,
    prompt: z.string(),
    options: z.array(z.string()),
  })
  .strict();
export type QuizQuestionPublic = z.infer<typeof QuizQuestionPublicSchema>;

export const AchievementEventSchema = z
  .object({
    id: z.string(),
    type: z.enum(['skill_mastered', 'roadmap_complete', 'streak_3', 'readiness_80']),
    title: z.string(),
    description: z.string(),
    skill: z.string().optional(),
  })
  .strict();
export type AchievementEvent = z.infer<typeof AchievementEventSchema>;

export const CohortAnalyticsSchema = z
  .object({
    totalStudents: z.number().int().min(0),
    averageReadinessOverall: z.number().min(0).max(100),
    averageReadinessByRole: z.array(
      z
        .object({
          roleId: z.string(),
          roleTitle: z.string(),
          studentCount: z.number().int().min(0),
          avgReadiness: z.number().min(0).max(100),
        })
        .strict(),
    ),
    topSkillGaps: z.array(
      z
        .object({
          skill: z.string(),
          missingCount: z.number().int().min(0),
          percentageMissing: z.number().min(0).max(100),
        })
        .strict(),
    ),
    readinessDistribution: z.array(
      z
        .object({
          bucket: z.string(),
          count: z.number().int().min(0),
        })
        .strict(),
    ),
    progressTrend: z.array(
      z
        .object({
          label: z.string(),
          avgReadiness: z.number().min(0).max(100),
          sampleSize: z.number().int().min(0),
        })
        .strict(),
    ),
    source: z.enum(['demo', 'csv']),
    warnings: z.array(z.string()),
  })
  .strict();
export type CohortAnalytics = z.infer<typeof CohortAnalyticsSchema>;

export const ProgressExportSchema = z
  .object({
    schemaVersion: z.literal(1),
    exportedAt: z.string().datetime(),
    targetRoleId: z.string().trim().min(1).max(64),
    resumeText: z.string().max(MAX_RESUME_CHARS).optional().default(''),
    manualSkills: z.array(z.string().trim().min(1).max(MAX_SKILL_NAME_CHARS)).max(MAX_SKILLS_COUNT),
    completedSkills: z
      .array(z.string().trim().min(1).max(MAX_SKILL_NAME_CHARS))
      .max(MAX_SKILLS_COUNT),
    masteredSkills: z
      .array(z.string().trim().min(1).max(MAX_SKILL_NAME_CHARS))
      .max(MAX_SKILLS_COUNT),
    hoursPerWeek: z.number().min(1).max(80),
    targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    quizStats: z
      .object({
        totalAnswered: z.number().int().min(0).max(10_000),
        totalCorrect: z.number().int().min(0).max(10_000),
        currentStreak: z.number().int().min(-50).max(500),
        currentDifficulty: DifficultySchema,
        askedQuestionIds: z.array(z.string().max(64)).max(500),
      })
      .strict(),
  })
  .strict();
export type ProgressExport = z.infer<typeof ProgressExportSchema>;

// AI structured output schemas
export const ResumeFeedbackSchema = z
  .object({
    summary: z.string().min(1).max(1200),
    strengths: z.array(z.string().min(1).max(300)).max(8),
    missingTechnicalKeywords: z.array(z.string().min(1).max(100)).max(15),
    resumeImprovements: z.array(z.string().min(1).max(400)).max(8),
    projectIdeas: z
      .array(
        z
          .object({
            title: z.string().min(1).max(150),
            description: z.string().min(1).max(400),
            skillsPracticed: z.array(z.string().min(1).max(60)).max(8),
          })
          .strict(),
      )
      .max(5),
  })
  .strict();
export type ResumeFeedback = z.infer<typeof ResumeFeedbackSchema>;

export const RoadmapExplanationSchema = z
  .object({
    overview: z.string().min(1).max(1200),
    orderingRationale: z.string().min(1).max(1200),
    skillImpactNotes: z
      .array(
        z
          .object({
            skill: z.string().min(1).max(80),
            whyItMatters: z.string().min(1).max(400),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();
export type RoadmapExplanation = z.infer<typeof RoadmapExplanationSchema>;

export const MockInterviewQuestionsSchema = z
  .object({
    roleTitle: z.string().min(1).max(120),
    questions: z
      .array(
        z
          .object({
            id: z.string().min(1).max(40),
            category: z.enum(['technical', 'hr']),
            difficulty: DifficultySchema,
            question: z.string().min(5).max(600),
            focusSkill: z.string().min(1).max(80),
            interviewerHint: z.string().min(1).max(300),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();
export type MockInterviewQuestions = z.infer<typeof MockInterviewQuestionsSchema>;

export const AnswerEvaluationSchema = z
  .object({
    correctnessScore: z.number().min(0).max(10),
    clarityScore: z.number().min(0).max(10),
    completenessScore: z.number().min(0).max(10),
    overallFeedback: z.string().min(1).max(1000),
    strengths: z.array(z.string().min(1).max(300)).max(6),
    improvementSuggestions: z.array(z.string().min(1).max(400)).max(6),
    sampleStrongPoints: z.array(z.string().min(1).max(300)).max(5),
  })
  .strict();
export type AnswerEvaluation = z.infer<typeof AnswerEvaluationSchema>;

export const ChatReplySchema = z
  .object({
    reply: z.string().min(1).max(2000),
    suggestedFollowUps: z.array(z.string().min(1).max(150)).max(4),
    inScope: z.boolean(),
  })
  .strict();
export type ChatReply = z.infer<typeof ChatReplySchema>;

export const EmailPreviewSchema = z
  .object({
    subject: z.string().max(300),
    recipients: z.array(z.string().max(254)).max(200),
    html: z.string().max(100_000),
    text: z.string().max(50_000),
    calendarPreview: z.string().max(50_000).optional(),
  })
  .strict();
export type EmailPreview = z.infer<typeof EmailPreviewSchema>;
