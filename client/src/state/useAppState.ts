import { useState } from 'react';
import type {
  AchievementEvent,
  AnswerEvaluation,
  ChatReply,
  Difficulty,
  MockInterviewQuestions,
  ProgressExport,
  QuizQuestionPublic,
  ResumeFeedback,
  RoadmapExplanation,
  RoadmapPlan,
  RoleDefinition,
  RoleReadinessResult,
  UserRole,
} from '@shared/index.js';

export interface SessionUser {
  email: string;
  role: UserRole;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

export interface QuizState {
  currentSkill: string;
  currentDifficulty: Difficulty;
  currentStreak: number;
  totalAnswered: number;
  totalCorrect: number;
  askedQuestionIds: string[];
  activeQuestion: QuizQuestionPublic | null;
  lastFeedback: {
    correct: boolean;
    explanation: string;
  } | null;
}

export interface AppMemoryState {
  token: string | null;
  user: SessionUser | null;
  roles: RoleDefinition[];
  availableSkills: string[];
  resumeText: string;
  manualSkills: string[];
  extractedSkills: string[];
  completedSkills: string[];
  masteredSkills: string[];
  targetRoleId: string;
  hoursPerWeek: number;
  targetDate: string;
  roleReadiness: RoleReadinessResult[];
  roadmap: RoadmapPlan | null;
  roadmapExplanation: {
    source: 'gemini' | 'fallback';
    notice?: string;
    data: RoadmapExplanation;
  } | null;
  resumeFeedback: { source: 'gemini' | 'fallback'; notice?: string; data: ResumeFeedback } | null;
  mockInterview: {
    source: 'gemini' | 'fallback';
    notice?: string;
    data: MockInterviewQuestions;
  } | null;
  answerEvaluation: {
    source: 'gemini' | 'fallback';
    notice?: string;
    data: AnswerEvaluation;
  } | null;
  chatHistory: ChatTurn[];
  lastChatMeta: {
    source: 'gemini' | 'fallback';
    notice?: string;
    suggestedFollowUps: string[];
  } | null;
  achievements: AchievementEvent[];
  quiz: QuizState;
}

function defaultTargetDate(): string {
  const future = new Date(Date.now() + 60 * 86_400_000);
  return future.toISOString().slice(0, 10);
}

export function createInitialState(): AppMemoryState {
  return {
    token: null,
    user: null,
    roles: [],
    availableSkills: [],
    resumeText: '',
    manualSkills: [],
    extractedSkills: [],
    completedSkills: [],
    masteredSkills: [],
    targetRoleId: 'backend-engineer',
    hoursPerWeek: 10,
    targetDate: defaultTargetDate(),
    roleReadiness: [],
    roadmap: null,
    roadmapExplanation: null,
    resumeFeedback: null,
    mockInterview: null,
    answerEvaluation: null,
    chatHistory: [],
    lastChatMeta: null,
    achievements: [],
    quiz: {
      currentSkill: 'sql',
      currentDifficulty: 'easy',
      currentStreak: 0,
      totalAnswered: 0,
      totalCorrect: 0,
      askedQuestionIds: [],
      activeQuestion: null,
      lastFeedback: null,
    },
  };
}

export function useAppState() {
  const [state, setState] = useState<AppMemoryState>(createInitialState);

  const resetSession = () => setState(createInitialState());

  const buildProgressExport = (): ProgressExport => ({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    targetRoleId: state.targetRoleId,
    resumeText: state.resumeText,
    manualSkills: state.manualSkills,
    completedSkills: state.completedSkills,
    masteredSkills: state.masteredSkills,
    hoursPerWeek: state.hoursPerWeek,
    targetDate: state.targetDate,
    quizStats: {
      totalAnswered: state.quiz.totalAnswered,
      totalCorrect: state.quiz.totalCorrect,
      currentStreak: state.quiz.currentStreak,
      currentDifficulty: state.quiz.currentDifficulty,
      askedQuestionIds: state.quiz.askedQuestionIds,
    },
  });

  const appendChatExchange = (
    userMsg: string,
    replyRes: { source: 'gemini' | 'fallback'; notice?: string; data: ChatReply },
  ) => {
    setState((prev) => ({
      ...prev,
      chatHistory: [
        ...prev.chatHistory,
        { role: 'user' as const, content: userMsg, timestamp: new Date().toISOString() },
        {
          role: 'assistant' as const,
          content: replyRes.data.reply,
          timestamp: new Date().toISOString(),
        },
      ].slice(-10),
      lastChatMeta: {
        source: replyRes.source,
        notice: replyRes.notice,
        suggestedFollowUps: replyRes.data.suggestedFollowUps,
      },
    }));
  };

  return {
    state,
    setState,
    resetSession,
    buildProgressExport,
    appendChatExchange,
  };
}
