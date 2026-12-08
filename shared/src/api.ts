import { z } from 'zod';
import {
  DifficultySchema,
  MAX_CHAT_HISTORY_TURNS,
  MAX_CHAT_MESSAGE_CHARS,
  MAX_CSV_BYTES,
  MAX_RESUME_CHARS,
  MAX_SKILL_NAME_CHARS,
  MAX_SKILLS_COUNT,
  ProgressExportSchema,
} from './domain.js';

const EmailSchema = z.string().trim().toLowerCase().email().max(254);
const SkillStringSchema = z.string().trim().min(1).max(MAX_SKILL_NAME_CHARS);
const RoleIdSchema = z.string().trim().min(1).max(64);
const DateYmdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');
const HttpsUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL must use https://');

// --- Auth ---
export const RequestOtpBodySchema = z
  .object({
    email: EmailSchema,
  })
  .strict();
export type RequestOtpBody = z.infer<typeof RequestOtpBodySchema>;

export const VerifyOtpBodySchema = z
  .object({
    email: EmailSchema,
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'OTP must be 6 digits'),
    challenge: z.string().trim().min(10).max(2048),
    isNew: z.boolean().optional().default(false),
  })
  .strict();
export type VerifyOtpBody = z.infer<typeof VerifyOtpBodySchema>;

export const DemoLoginBodySchema = z.object({}).strict();
export type DemoLoginBody = z.infer<typeof DemoLoginBodySchema>;

// --- Core Engine ---
export const ExtractSkillsBodySchema = z
  .object({
    resumeText: z.string().trim().min(1).max(MAX_RESUME_CHARS),
    manualSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
  })
  .strict();
export type ExtractSkillsBody = z.infer<typeof ExtractSkillsBodySchema>;

export const AnalyzeRolesBodySchema = z
  .object({
    skills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    targetRoleId: RoleIdSchema.optional(),
  })
  .strict();
export type AnalyzeRolesBody = z.infer<typeof AnalyzeRolesBodySchema>;

export const GenerateRoadmapBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    hoursPerWeek: z.number().min(1).max(80),
    targetDate: DateYmdSchema,
    completedSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
  })
  .strict();
export type GenerateRoadmapBody = z.infer<typeof GenerateRoadmapBodySchema>;

export const QuizNextBodySchema = z
  .object({
    skill: SkillStringSchema,
    difficulty: DifficultySchema.optional(),
    askedQuestionIds: z.array(z.string().trim().min(1).max(64)).max(200).optional().default([]),
  })
  .strict();
export type QuizNextBody = z.infer<typeof QuizNextBodySchema>;

export const QuizSubmitBodySchema = z
  .object({
    questionId: z.string().trim().min(1).max(64),
    selectedIndex: z.number().int().min(0).max(10),
    currentStreak: z.number().int().min(-50).max(500),
    currentDifficulty: DifficultySchema,
    masteredSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    targetRoleId: RoleIdSchema,
    roadmapSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
  })
  .strict();
export type QuizSubmitBody = z.infer<typeof QuizSubmitBodySchema>;

export const ImportProgressBodySchema = ProgressExportSchema;
export type ImportProgressBody = z.infer<typeof ImportProgressBodySchema>;

// --- Gemini AI ---
export const AiResumeFeedbackBodySchema = z
  .object({
    resumeText: z.string().trim().min(10).max(MAX_RESUME_CHARS),
    extractedSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    targetRoleId: RoleIdSchema,
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    readinessScore: z.number().int().min(0).max(100).optional(),
    missingSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    hoursPerWeek: z.number().int().min(1).max(80).optional(),
    targetDate: DateYmdSchema.optional(),
  })
  .strict();
export type AiResumeFeedbackBody = z.infer<typeof AiResumeFeedbackBodySchema>;

export const AiRoadmapExplanationBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    orderedSkills: z.array(SkillStringSchema).max(50),
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    readinessScore: z.number().int().min(0).max(100).optional(),
    missingSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    hoursPerWeek: z.number().int().min(1).max(80).optional(),
    targetDate: DateYmdSchema.optional(),
  })
  .strict();
export type AiRoadmapExplanationBody = z.infer<typeof AiRoadmapExplanationBodySchema>;

export const AiMockInterviewBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    focusType: z.enum(['technical', 'hr', 'mixed']).optional().default('mixed'),
    readinessScore: z.number().int().min(0).max(100).optional(),
    missingSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    hoursPerWeek: z.number().int().min(1).max(80).optional(),
    targetDate: DateYmdSchema.optional(),
  })
  .strict();
export type AiMockInterviewBody = z.infer<typeof AiMockInterviewBodySchema>;

export const AiEvaluateAnswerBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    question: z.string().trim().min(5).max(1000),
    answer: z.string().trim().min(1).max(4000),
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    readinessScore: z.number().int().min(0).max(100).optional(),
    missingSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    hoursPerWeek: z.number().int().min(1).max(80).optional(),
    targetDate: DateYmdSchema.optional(),
  })
  .strict();
export type AiEvaluateAnswerBody = z.infer<typeof AiEvaluateAnswerBodySchema>;

export const ChatTurnSchema = z
  .object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_CHARS),
  })
  .strict();

export const AiChatBodySchema = z
  .object({
    targetRoleId: RoleIdSchema.optional(),
    currentSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    readinessScore: z.number().int().min(0).max(100).optional(),
    missingSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT).optional().default([]),
    hoursPerWeek: z.number().int().min(1).max(80).optional(),
    targetDate: DateYmdSchema.optional(),
    history: z.array(ChatTurnSchema).max(MAX_CHAT_HISTORY_TURNS).optional().default([]),
    message: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_CHARS),
  })
  .strict();
export type AiChatBody = z.infer<typeof AiChatBodySchema>;

// --- Email ---
export const WeeklyReportEmailBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    completedSkills: z.array(SkillStringSchema).max(MAX_SKILLS_COUNT),
    quizzesTaken: z.number().int().min(0).max(10_000),
    quizAccuracyPct: z.number().min(0).max(100),
    roadmapProgressPct: z.number().min(0).max(100),
  })
  .strict();
export type WeeklyReportEmailBody = z.infer<typeof WeeklyReportEmailBodySchema>;

export const PrepReminderEmailBodySchema = z
  .object({
    targetRoleId: RoleIdSchema,
    pendingTasks: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
    milestoneTitle: z.string().trim().min(1).max(120),
    reminderDateTimeIso: z.string().datetime(),
    durationMinutes: z.number().int().min(15).max(240).optional().default(60),
  })
  .strict();
export type PrepReminderEmailBody = z.infer<typeof PrepReminderEmailBodySchema>;

export const AchievementEmailBodySchema = z
  .object({
    achievementTitle: z.string().trim().min(1).max(120),
    achievementDescription: z.string().trim().min(1).max(400),
    targetRoleId: RoleIdSchema,
  })
  .strict();
export type AchievementEmailBody = z.infer<typeof AchievementEmailBodySchema>;

export const PlacementAnnouncementBodySchema = z
  .object({
    company: z.string().trim().min(1).max(120),
    roleTitle: z.string().trim().min(1).max(120),
    eligibility: z.string().trim().min(1).max(500),
    deadline: z.string().trim().min(1).max(100),
    applyUrl: HttpsUrlSchema,
    notes: z.string().trim().max(1000).optional().default(''),
    recipientsRaw: z.string().trim().min(3).max(20_000),
  })
  .strict();
export type PlacementAnnouncementBody = z.infer<typeof PlacementAnnouncementBodySchema>;

export const InterviewNotificationBodySchema = z
  .object({
    company: z.string().trim().min(1).max(120),
    roundName: z.string().trim().min(1).max(120),
    interviewDateTimeIso: z.string().datetime(),
    durationMinutes: z.number().int().min(15).max(240).optional().default(45),
    locationOrLink: z.string().trim().min(1).max(300),
    instructions: z.string().trim().max(1000).optional().default(''),
    recipientsRaw: z.string().trim().min(3).max(20_000),
  })
  .strict();
export type InterviewNotificationBody = z.infer<typeof InterviewNotificationBodySchema>;

// --- Officer Analytics ---
export const AnalyzeCsvBodySchema = z
  .object({
    filename: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((f) => f.toLowerCase().endsWith('.csv'), 'File must have a .csv extension'),
    mimeType: z
      .enum(['text/csv', 'application/vnd.ms-excel', 'text/plain', ''])
      .optional()
      .default('text/csv'),
    csvContent: z.string().min(1).max(MAX_CSV_BYTES),
  })
  .strict();
export type AnalyzeCsvBody = z.infer<typeof AnalyzeCsvBodySchema>;
