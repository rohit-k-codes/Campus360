import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  AchievementEvent,
  AnswerEvaluation,
  MockInterviewQuestions,
  ProgressExport,
  QuizQuestionPublic,
  ResumeFeedback,
  RoadmapExplanation,
  RoadmapPlan,
  RoleDefinition,
  RoleReadinessResult,
} from '@shared/index.js';
import { apiFetch, ApiClientError } from '../api/client';
import type { AppMemoryState, ChatTurn } from '../state/useAppState';

type StudentTab = 'profile' | 'analysis' | 'roadmap' | 'practice' | 'chat' | 'report';

interface StudentWorkspaceProps {
  state: AppMemoryState;
  setState: React.Dispatch<React.SetStateAction<AppMemoryState>>;
  buildProgressExport: () => ProgressExport;
  appendChatExchange: (
    userMsg: string,
    replyRes: {
      source: 'gemini' | 'fallback';
      notice?: string;
      data: { reply: string; suggestedFollowUps: string[]; inScope: boolean };
    },
  ) => void;
}

export function StudentWorkspace({
  state,
  setState,
  buildProgressExport,
  appendChatExchange,
}: StudentWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('profile');
  const [manualSkillInput, setManualSkillInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Practice / Mock Interview local inputs
  const [focusType, setFocusType] = useState<'technical' | 'hr' | 'mixed'>('mixed');
  const [selectedMockQ, setSelectedMockQ] = useState('');
  const [mockAnswer, setMockAnswer] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [reminderDateTime, setReminderDateTime] = useState('2026-12-15T18:00');
  const [showOnboarding, setShowOnboarding] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  const pageHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    pageHeadingRef.current?.focus();
  }, [activeTab]);

  const getAllSkills = (s: AppMemoryState = state): string[] =>
    Array.from(
      new Set([...s.extractedSkills, ...s.manualSkills, ...s.completedSkills, ...s.masteredSkills]),
    );

  const runAnalysis = async (skillsToAnalyze: string[], targetRoleId: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const res = await apiFetch<{
      normalizedSkills: string[];
      roleReadiness: RoleReadinessResult[];
    }>('/api/core/analyze', {
      token: state.token,
      signal: controller.signal,
      body: { skills: skillsToAnalyze, targetRoleId },
    });

    setState((prev) => ({
      ...prev,
      roleReadiness: res.roleReadiness,
    }));
  };

  // Load roles on first mount
  useEffect(() => {
    if (!state.token || state.roles.length > 0) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await apiFetch<{ roles: RoleDefinition[]; skills: Array<{ name: string }> }>(
          '/api/core/roles',
          { token: state.token, signal: controller.signal },
        );
        setState((prev) => ({
          ...prev,
          roles: res.roles,
          availableSkills: res.skills.map((s) => s.name),
          targetRoleId: prev.targetRoleId || res.roles[0]?.id || 'backend-engineer',
        }));
      } catch {
        // Ignore abort
      }
    })();
    return () => controller.abort();
  }, [state.token, state.roles.length, setState]);

  const selectedReadiness =
    state.roleReadiness.find((r) => r.roleId === state.targetRoleId) ??
    state.roleReadiness[0] ??
    null;

  const handleExtractSkills = async (e: FormEvent) => {
    e.preventDefault();
    if (!state.resumeText.trim()) return;
    setBusyAction('extract');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ extractedSkills: string[]; normalizedSkills: string[] }>(
        '/api/core/extract-skills',
        {
          token: state.token,
          body: { resumeText: state.resumeText, manualSkills: state.manualSkills },
        },
      );
      setState((prev) => ({
        ...prev,
        extractedSkills: res.extractedSkills,
      }));
      await runAnalysis(res.normalizedSkills, state.targetRoleId);
      setStatusMsg(
        `Extracted ${res.extractedSkills.length} skill(s) from resume and updated readiness.`,
      );
      setActiveTab('analysis');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Skill extraction failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddManualSkill = async () => {
    const raw = manualSkillInput.trim();
    if (!raw) return;
    const nextManual = Array.from(new Set([...state.manualSkills, raw]));
    setManualSkillInput('');
    setState((prev) => ({ ...prev, manualSkills: nextManual }));
    try {
      await runAnalysis(
        Array.from(
          new Set([
            ...state.extractedSkills,
            ...nextManual,
            ...state.completedSkills,
            ...state.masteredSkills,
          ]),
        ),
        state.targetRoleId,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to analyze skill.');
    }
  };

  const handleDownloadProgress = () => {
    const payload = buildProgressExport();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campus360-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProgress = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('import');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsedJson: unknown = JSON.parse(text);
      const res = await apiFetch<{
        targetRoleId: string;
        resumeText: string;
        manualSkills: string[];
        completedSkills: string[];
        masteredSkills: string[];
        allKnownSkills: string[];
        hoursPerWeek: number;
        targetDate: string;
        quizStats: AppMemoryState['quiz'];
        roadmap: RoadmapPlan;
      }>('/api/core/progress/import', {
        token: state.token,
        body: parsedJson,
      });

      setState((prev) => ({
        ...prev,
        targetRoleId: res.targetRoleId,
        resumeText: res.resumeText,
        manualSkills: res.manualSkills,
        completedSkills: res.completedSkills,
        masteredSkills: res.masteredSkills,
        hoursPerWeek: res.hoursPerWeek,
        targetDate: res.targetDate,
        roadmap: res.roadmap,
        quiz: {
          ...prev.quiz,
          ...res.quizStats,
          activeQuestion: null,
          lastFeedback: null,
        },
      }));
      await runAnalysis(res.allKnownSkills, res.targetRoleId);
      setStatusMsg('Progress imported and all readiness scores recomputed server-side.');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Invalid progress JSON file.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiResumeFeedback = async () => {
    if (!state.resumeText.trim()) {
      setErrorMsg('Paste your resume text in Profile & Resume first.');
      return;
    }
    setBusyAction('ai-resume');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        source: 'gemini' | 'fallback';
        notice?: string;
        data: ResumeFeedback;
      }>('/api/ai/resume-feedback', {
        token: state.token,
        body: {
          resumeText: state.resumeText,
          extractedSkills: getAllSkills(),
          targetRoleId: state.targetRoleId,
        },
      });
      setState((prev) => ({ ...prev, resumeFeedback: res }));
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'AI resume feedback failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateRoadmap = async () => {
    setBusyAction('roadmap');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const plan = await apiFetch<RoadmapPlan>('/api/core/roadmap', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          currentSkills: getAllSkills(),
          hoursPerWeek: state.hoursPerWeek,
          targetDate: state.targetDate,
          completedSkills: state.completedSkills,
        },
      });
      setState((prev) => ({ ...prev, roadmap: plan, roadmapExplanation: null }));
      setStatusMsg(`Generated ${plan.totalWeeks}-week prerequisite-ordered roadmap.`);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Roadmap generation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiRoadmapExplain = async () => {
    if (!state.roadmap) return;
    setBusyAction('ai-roadmap');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        source: 'gemini' | 'fallback';
        notice?: string;
        data: RoadmapExplanation;
      }>('/api/ai/roadmap-explanation', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          orderedSkills: state.roadmap.topologicalOrder,
          currentSkills: getAllSkills(),
          readinessScore: selectedReadiness?.readinessScore,
          missingSkills: selectedReadiness?.missingSkills.map((skill) => skill.skill) ?? [],
          hoursPerWeek: state.hoursPerWeek,
          targetDate: state.targetDate,
        },
      });
      setState((prev) => ({ ...prev, roadmapExplanation: res }));
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to explain roadmap.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleCompletedSkill = async (skill: string) => {
    const nextCompleted = state.completedSkills.includes(skill)
      ? state.completedSkills.filter((s) => s !== skill)
      : [...state.completedSkills, skill];
    setState((prev) => ({ ...prev, completedSkills: nextCompleted }));
    await runAnalysis(
      Array.from(
        new Set([
          ...state.extractedSkills,
          ...state.manualSkills,
          ...nextCompleted,
          ...state.masteredSkills,
        ]),
      ),
      state.targetRoleId,
    );
  };

  const handleSendPrepReminder = async () => {
    if (!state.roadmap || state.roadmap.weeks.length === 0) return;
    setBusyAction('prep-email');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const firstWeek = state.roadmap.weeks[0]!;
      const res = await apiFetch<{ message: string }>('/api/email/prep-reminder', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          pendingTasks: firstWeek.tasks.map((t) => t.actionItem),
          milestoneTitle: state.roadmap.milestones[0]?.title ?? `Week ${firstWeek.weekNumber} Plan`,
          reminderDateTimeIso: new Date(reminderDateTime).toISOString(),
          durationMinutes: 60,
        },
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to send reminder.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadNextQuestion = async () => {
    setBusyAction('quiz-next');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ question: QuizQuestionPublic | null }>('/api/core/quiz/next', {
        token: state.token,
        body: {
          skill: state.quiz.currentSkill,
          difficulty: state.quiz.currentDifficulty,
          askedQuestionIds: state.quiz.askedQuestionIds,
        },
      });
      setState((prev) => ({
        ...prev,
        quiz: {
          ...prev.quiz,
          activeQuestion: res.question,
          lastFeedback: null,
        },
      }));
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to load quiz question.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitQuizAnswer = async (selectedIndex: number) => {
    const q = state.quiz.activeQuestion;
    if (!q) return;
    setBusyAction('quiz-submit');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        correct: boolean;
        explanation: string;
        nextDifficulty: 'easy' | 'medium' | 'hard';
        nextStreak: number;
        updatedSkills: string[];
        updatedMasteredSkills: string[];
        updatedReadiness: RoleReadinessResult;
        achievements: AchievementEvent[];
      }>('/api/core/quiz/submit', {
        token: state.token,
        body: {
          questionId: q.id,
          selectedIndex,
          currentStreak: state.quiz.currentStreak,
          currentDifficulty: state.quiz.currentDifficulty,
          masteredSkills: state.masteredSkills,
          currentSkills: getAllSkills(),
          targetRoleId: state.targetRoleId,
          roadmapSkills: state.roadmap?.topologicalOrder ?? [],
        },
      });

      setState((prev) => ({
        ...prev,
        masteredSkills: res.updatedMasteredSkills,
        achievements: [...prev.achievements, ...res.achievements],
        quiz: {
          ...prev.quiz,
          currentDifficulty: res.nextDifficulty,
          currentStreak: res.nextStreak,
          totalAnswered: prev.quiz.totalAnswered + 1,
          totalCorrect: prev.quiz.totalCorrect + (res.correct ? 1 : 0),
          askedQuestionIds: [...prev.quiz.askedQuestionIds, q.id],
          activeQuestion: null,
          lastFeedback: {
            correct: res.correct,
            explanation: res.explanation,
          },
        },
      }));
      await runAnalysis(res.updatedSkills, state.targetRoleId);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to submit answer.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateMockInterview = async () => {
    setBusyAction('mock-gen');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        source: 'gemini' | 'fallback';
        notice?: string;
        data: MockInterviewQuestions;
      }>('/api/ai/mock-interview', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          currentSkills: getAllSkills(),
          focusType,
          readinessScore: selectedReadiness?.readinessScore,
          missingSkills: selectedReadiness?.missingSkills.map((skill) => skill.skill) ?? [],
          hoursPerWeek: state.hoursPerWeek,
          targetDate: state.targetDate,
        },
      });
      setState((prev) => ({ ...prev, mockInterview: res, answerEvaluation: null }));
      if (res.data.questions[0]) {
        setSelectedMockQ(res.data.questions[0].question);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Mock interview generation failed.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleEvaluateMockAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMockQ || !mockAnswer.trim()) return;
    setBusyAction('mock-eval');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        source: 'gemini' | 'fallback';
        notice?: string;
        data: AnswerEvaluation;
      }>('/api/ai/evaluate-answer', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          question: selectedMockQ,
          answer: mockAnswer,
        },
      });
      setState((prev) => ({ ...prev, answerEvaluation: res }));
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Answer evaluation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    const msg = chatInput.trim();
    if (!msg) return;
    if (!window.confirm('Send this message to the Campus360 AI assistant?')) return;
    setBusyAction('chat');
    setErrorMsg(null);
    setChatInput('');
    try {
      const res = await apiFetch<{
        source: 'gemini' | 'fallback';
        notice?: string;
        data: { reply: string; suggestedFollowUps: string[]; inScope: boolean };
      }>('/api/ai/chat', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          currentSkills: getAllSkills(),
          readinessScore: selectedReadiness?.readinessScore,
          missingSkills: selectedReadiness?.missingSkills.map((skill) => skill.skill) ?? [],
          hoursPerWeek: state.hoursPerWeek,
          targetDate: state.targetDate,
          history: state.chatHistory
            .slice(-10)
            .map(({ role, content }) => ({ role, content })) as ChatTurn[],
          message: msg,
        },
      });
      appendChatExchange(msg, res);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Chat request failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWeeklyReport = async () => {
    setBusyAction('weekly-report');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const roadmapTotal = state.roadmap?.topologicalOrder.length ?? 0;
      const roadmapDone = state.completedSkills.length;
      const roadmapProgressPct =
        roadmapTotal > 0 ? Math.min(100, Math.round((roadmapDone / roadmapTotal) * 100)) : 0;
      const accuracy =
        state.quiz.totalAnswered > 0
          ? Math.round((state.quiz.totalCorrect / state.quiz.totalAnswered) * 100)
          : 0;

      const res = await apiFetch<{ message: string }>('/api/email/weekly-report', {
        token: state.token,
        body: {
          targetRoleId: state.targetRoleId,
          completedSkills: getAllSkills(),
          quizzesTaken: state.quiz.totalAnswered,
          quizAccuracyPct: accuracy,
          roadmapProgressPct,
        },
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to email report.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmailAchievement = async (ach: AchievementEvent) => {
    setBusyAction(`ach-${ach.id}`);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ sent: boolean; smtpConfigured: boolean }>(
        '/api/email/achievement',
        {
          token: state.token,
          body: {
            achievementTitle: ach.title,
            achievementDescription: ach.description,
            targetRoleId: state.targetRoleId,
          },
        },
      );
      setStatusMsg(
        res.sent
          ? `Achievement "${ach.title}" emailed to your address.`
          : 'SMTP not configured on server; achievement recorded in session.',
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to email achievement.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div>
      <nav aria-label="Campus360 progress" className="progress-nav">
        <ol className="step-progress">
          {(
            [
              ['profile', 'Profile'],
              ['analysis', 'Role'],
              ['roadmap', 'Roadmap'],
              ['practice', 'Practice'],
              ['chat', 'Chatbot'],
              ['report', 'Report'],
            ] as const
          ).map(([id, label], index) => {
            const activeIndex = [
              'profile',
              'analysis',
              'roadmap',
              'practice',
              'chat',
              'report',
            ].indexOf(activeTab);
            return (
              <li key={id} className={index <= activeIndex ? 'step-progress-active' : ''}>
                <button
                  type="button"
                  aria-current={activeTab === id ? 'step' : undefined}
                  onClick={() => setActiveTab(id)}
                >
                  <span className="step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>{label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <header className="page-header">
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          <ol>
            <li>Campus360</li>
            <li aria-current="page">
              {activeTab === 'profile'
                ? 'Profile'
                : activeTab === 'analysis'
                  ? 'Role & Gap Analysis'
                  : activeTab === 'roadmap'
                    ? 'Roadmap'
                    : activeTab === 'practice'
                      ? 'Practice'
                      : activeTab === 'chat'
                        ? 'Chatbot'
                        : 'Report'}
            </li>
          </ol>
        </nav>
        <h1 ref={pageHeadingRef} tabIndex={-1}>
          {activeTab === 'profile'
            ? 'Profile & Resume'
            : activeTab === 'analysis'
              ? 'Role & Gap Analysis'
              : activeTab === 'roadmap'
                ? 'Career Roadmap'
                : activeTab === 'practice'
                  ? 'Practice & Mock Interview'
                  : activeTab === 'chat'
                    ? 'Career Chatbot'
                    : 'Progress Report'}
        </h1>
      </header>

      {showOnboarding && (
        <aside className="card" aria-label="First-run guided onboarding">
          <h2>Get ready in 3 steps</h2>
          <ol>
            <li>Add resume skills or manual skills.</li>
            <li>Choose a target role and generate your roadmap.</li>
            <li>Practice with the quiz, then send a progress report.</li>
          </ol>
          <button type="button" className="btn" onClick={() => setShowOnboarding(false)}>
            Got it
          </button>
        </aside>
      )}

      {selectedReadiness && (
        <aside className="card" aria-label="Next best action">
          <h2>Next best action</h2>
          <p>
            <strong>
              Practice{' '}
              {selectedReadiness.missingSkills[0]?.skill ?? 'your lowest prerequisite skill'}
            </strong>
          </p>
          <p>
            Why: this skill has the greatest current weight among your missing role requirements.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setActiveTab('practice')}
          >
            Start practice
          </button>
        </aside>
      )}

      {errorMsg && (
        <div className="alert alert-danger" role="alert" aria-live="assertive">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="alert alert-success" role="status" aria-live="polite">
          {statusMsg}
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="grid-2">
          <div className="card">
            <h2>Resume Skill Extractor</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              Paste plain-text resume content (up to 20,000 characters). No files are stored on the
              server.
            </p>
            <form onSubmit={(e) => void handleExtractSkills(e)}>
              <div className="form-field">
                <label htmlFor="resume-text">Resume Plain Text</label>
                <textarea
                  id="resume-text"
                  className="textarea"
                  maxLength={20000}
                  placeholder="Example: Built REST APIs using Node.js, TypeScript, and PostgreSQL. Deployed with Docker and Git..."
                  value={state.resumeText}
                  onChange={(e) => setState((prev) => ({ ...prev, resumeText: e.target.value }))}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyAction === 'extract' || !state.resumeText.trim()}
              >
                {busyAction === 'extract' ? 'Analyzing...' : 'Extract Skills & Analyze Roles'}
              </button>
            </form>
          </div>

          <div className="card">
            <h2>Manual Skills &amp; Portable Progress</h2>
            <div className="form-field">
              <label htmlFor="manual-skill">
                Add Skill (aliases like js, postgres, ml supported)
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  id="manual-skill"
                  className="input"
                  placeholder="e.g. sql, react, docker"
                  value={manualSkillInput}
                  onChange={(e) => setManualSkillInput(e.target.value)}
                />
                <button type="button" className="btn" onClick={() => void handleAddManualSkill()}>
                  Add
                </button>
              </div>
            </div>

            <div>
              <strong>Current Session Skills ({getAllSkills().length}):</strong>
              <div className="pill-list">
                {getAllSkills().length === 0 ? (
                  <span style={{ color: 'var(--text-muted)' }}>No skills added yet.</span>
                ) : (
                  getAllSkills().map((skill) => (
                    <span key={skill} className="badge badge-primary">
                      {skill}
                    </span>
                  ))
                )}
              </div>
            </div>

            <hr
              style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }}
            />
            <h3>User-Held Progress (Stateless)</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              Download your session JSON to continue later. On import, the server validates schema
              and recomputes all scores.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={handleDownloadProgress}>
                Download My Progress (JSON)
              </button>
              <label className="btn" style={{ cursor: 'pointer' }}>
                Import Progress (JSON)
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => void handleImportProgress(e)}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'analysis' && (
        <div>
          <div className="card">
            <div className="form-field">
              <label htmlFor="target-role-select">Target Placement Role</label>
              <select
                id="target-role-select"
                className="select"
                value={state.targetRoleId}
                onChange={(e) => {
                  const nextRoleId = e.target.value;
                  setState((prev) => ({ ...prev, targetRoleId: nextRoleId }));
                  void runAnalysis(getAllSkills(), nextRoleId);
                }}
              >
                {state.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.category})
                  </option>
                ))}
              </select>
            </div>

            {selectedReadiness ? (
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '0.4rem',
                  }}
                >
                  <strong>{selectedReadiness.roleTitle} Readiness</strong>
                  <span
                    className="badge badge-primary"
                    title="Readiness = matched role-skill weight divided by total role-skill weight × 100"
                  >
                    {selectedReadiness.readinessScore}% · Formula
                  </span>
                </div>
                <div className="progress-bar-track" aria-label="Role readiness score">
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${selectedReadiness.readinessScore}%` }}
                  />
                </div>
                <p style={{ marginTop: '0.75rem' }}>{selectedReadiness.explanation}</p>

                <div className="grid-2">
                  <div>
                    <h3>Matched Skills ({selectedReadiness.matchedSkills.length})</h3>
                    <div className="pill-list">
                      {selectedReadiness.matchedSkills.map((s) => (
                        <span key={s.skill} className="badge badge-success">
                          {s.skill} (w={s.weight})
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3>
                      Missing Gaps Ranked by Weight ({selectedReadiness.missingSkills.length})
                    </h3>
                    <div className="pill-list">
                      {selectedReadiness.missingSkills.map((s) => (
                        <span key={s.skill} className="badge badge-warning">
                          {s.skill} (w={s.weight}, {s.estimatedHours}h)
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p style={{ color: 'var(--text-muted)' }}>
                Extract skills from your resume or add skills manually to compute readiness.
              </p>
            )}
          </div>

          <div className="card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <h2 style={{ marginBottom: 0 }}>AI Resume Feedback</h2>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction === 'ai-resume' || !state.resumeText.trim()}
                onClick={() => void handleAiResumeFeedback()}
              >
                {busyAction === 'ai-resume' ? 'Analyzing with AI...' : 'Get AI Resume Feedback'}
              </button>
            </div>

            {state.resumeFeedback && (
              <div style={{ marginTop: '1rem' }} aria-live="polite">
                {state.resumeFeedback.notice && (
                  <div className="alert alert-warning">{state.resumeFeedback.notice}</div>
                )}
                <p>{state.resumeFeedback.data.summary}</p>
                <h4>Missing Technical Keywords</h4>
                <div className="pill-list">
                  {state.resumeFeedback.data.missingTechnicalKeywords.map((kw) => (
                    <span key={kw} className="badge badge-warning">
                      {kw}
                    </span>
                  ))}
                </div>
                <h4>Resume Improvements</h4>
                <ul>
                  {state.resumeFeedback.data.resumeImprovements.map((imp) => (
                    <li key={imp}>{imp}</li>
                  ))}
                </ul>
                <h4>Recommended Portfolio Projects</h4>
                <ul>
                  {state.resumeFeedback.data.projectIdeas.map((p) => (
                    <li key={p.title}>
                      <strong>{p.title}:</strong> {p.description}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {state.roleReadiness.length > 0 && (
            <div className="card">
              <h3>Best-Fit Role Ranking</h3>
              <ol>
                {state.roleReadiness.slice(0, 5).map((r) => (
                  <li key={r.roleId}>
                    <strong>{r.roleTitle}</strong> — {r.readinessScore}% ({r.matchedWeight}/
                    {r.totalWeight} weight)
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {activeTab === 'roadmap' && (
        <div>
          <div className="card">
            <h2>Prerequisite-Ordered Study Roadmap</h2>
            <div className="grid-2">
              <div className="form-field">
                <label htmlFor="hours-week">Study Hours / Week</label>
                <input
                  id="hours-week"
                  type="number"
                  min={1}
                  max={80}
                  className="input"
                  value={state.hoursPerWeek}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, hoursPerWeek: Number(e.target.value) || 10 }))
                  }
                />
              </div>
              <div className="form-field">
                <label htmlFor="target-date">Target Placement Date</label>
                <input
                  id="target-date"
                  type="date"
                  className="input"
                  value={state.targetDate}
                  onChange={(e) => setState((prev) => ({ ...prev, targetDate: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction === 'roadmap'}
                onClick={() => void handleGenerateRoadmap()}
              >
                {busyAction === 'roadmap' ? 'Building Plan...' : 'Generate Roadmap'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!state.roadmap || busyAction === 'ai-roadmap'}
                onClick={() => void handleAiRoadmapExplain()}
              >
                {busyAction === 'ai-roadmap' ? 'Explaining...' : 'AI Explain Ordering'}
              </button>
            </div>
          </div>

          {state.roadmapExplanation && (
            <div className="card" aria-live="polite">
              <h3>Why This Roadmap Order?</h3>
              {state.roadmapExplanation.notice && (
                <div className="alert alert-warning">{state.roadmapExplanation.notice}</div>
              )}
              <p>{state.roadmapExplanation.data.overview}</p>
              <p>
                <strong>Ordering Rationale:</strong>{' '}
                {state.roadmapExplanation.data.orderingRationale}
              </p>
              <ul>
                {state.roadmapExplanation.data.skillImpactNotes.map((n) => (
                  <li key={n.skill}>
                    <strong>{n.skill}:</strong> {n.whyItMatters}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {state.roadmap && (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <h3>
                  {state.roadmap.totalWeeks} Week Plan ({state.roadmap.totalEstimatedHours}h total)
                </h3>
                <span
                  className={`badge ${state.roadmap.feasibleWithinTarget ? 'badge-success' : 'badge-warning'}`}
                >
                  {state.roadmap.feasibleWithinTarget
                    ? 'Fits Target Date'
                    : 'Exceeds Target Date — Increase Hours/Week'}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  marginBottom: '1rem',
                }}
              >
                <label htmlFor="reminder-dt">Schedule Week 1 Study Reminder (.ics):</label>
                <input
                  id="reminder-dt"
                  type="datetime-local"
                  className="input"
                  style={{ width: 'auto' }}
                  value={reminderDateTime}
                  onChange={(e) => setReminderDateTime(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busyAction === 'prep-email' || state.roadmap.weeks.length === 0}
                  onClick={() => void handleSendPrepReminder()}
                >
                  {busyAction === 'prep-email' ? 'Sending...' : 'Email .ics Reminder'}
                </button>
              </div>

              {state.roadmap.weeks.map((week) => (
                <div
                  key={week.weekNumber}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    padding: '0.85rem',
                    marginBottom: '0.75rem',
                  }}
                >
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}
                  >
                    <strong>
                      Week {week.weekNumber} ({week.startDate} to {week.endDate}) —{' '}
                      {week.totalHours}h
                    </strong>
                    {week.milestoneReached && (
                      <span className="badge badge-success">
                        Milestone: {week.milestoneReached}
                      </span>
                    )}
                  </div>
                  <ul>
                    {week.tasks.map((task) => {
                      const done = state.completedSkills.includes(task.skill);
                      return (
                        <li
                          key={`${week.weekNumber}-${task.skill}`}
                          style={{ marginBottom: '0.35rem' }}
                        >
                          <label
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                          >
                            <input
                              type="checkbox"
                              checked={done}
                              onChange={() => void handleToggleCompletedSkill(task.skill)}
                            />
                            <span>
                              <strong>{task.skill}</strong> ({task.allocatedHoursThisWeek}h) —{' '}
                              {task.actionItem}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'practice' && (
        <div className="grid-2">
          <div className="card">
            <h2>Adaptive Skill Quiz</h2>
            <div
              style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}
            >
              <span className="badge badge-primary">
                Difficulty: {state.quiz.currentDifficulty}
              </span>
              <span className="badge">Streak: {state.quiz.currentStreak}</span>
              <span className="badge">
                Score: {state.quiz.totalCorrect}/{state.quiz.totalAnswered}
              </span>
            </div>

            <div className="form-field">
              <label htmlFor="quiz-skill">Quiz Topic</label>
              <select
                id="quiz-skill"
                className="select"
                value={state.quiz.currentSkill}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    quiz: { ...prev.quiz, currentSkill: e.target.value, activeQuestion: null },
                  }))
                }
              >
                {(state.availableSkills.length > 0
                  ? state.availableSkills
                  : ['sql', 'javascript', 'data structures & algorithms', 'python', 'rest apis']
                ).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={busyAction === 'quiz-next'}
              onClick={() => void handleLoadNextQuestion()}
            >
              {busyAction === 'quiz-next' ? 'Loading...' : 'Next Adaptive Question'}
            </button>

            {state.quiz.activeQuestion && (
              <div style={{ marginTop: '1rem' }} aria-live="polite">
                <p>
                  <strong>[{state.quiz.activeQuestion.difficulty.toUpperCase()}]</strong>{' '}
                  {state.quiz.activeQuestion.prompt}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  {state.quiz.activeQuestion.options.map((opt, idx) => (
                    <button
                      key={opt}
                      type="button"
                      className="btn"
                      style={{ justifyContent: 'flex-start', textAlign: 'left' }}
                      disabled={busyAction === 'quiz-submit'}
                      onClick={() => void handleSubmitQuizAnswer(idx)}
                    >
                      {idx + 1}. {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {state.quiz.lastFeedback && (
              <div
                className={`alert ${state.quiz.lastFeedback.correct ? 'alert-success' : 'alert-warning'}`}
                style={{ marginTop: '1rem' }}
                aria-live="polite"
              >
                <strong>{state.quiz.lastFeedback.correct ? 'Correct!' : 'Incorrect'}</strong>{' '}
                {state.quiz.lastFeedback.explanation}
              </div>
            )}

            {state.achievements.length > 0 && (
              <div style={{ marginTop: '1rem' }}>
                <h3>Unlocked Achievements</h3>
                {state.achievements.map((ach) => (
                  <div
                    key={ach.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.4rem',
                    }}
                  >
                    <span className="badge badge-success">{ach.title}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busyAction === `ach-${ach.id}`}
                      onClick={() => void handleEmailAchievement(ach)}
                    >
                      Email Badge
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>AI Mock Interview &amp; Evaluation</h2>
            <div
              style={{
                display: 'flex',
                gap: '0.5rem',
                alignItems: 'center',
                flexWrap: 'wrap',
                marginBottom: '0.75rem',
              }}
            >
              <label htmlFor="mock-focus">Focus:</label>
              <select
                id="mock-focus"
                className="select"
                style={{ width: 'auto' }}
                value={focusType}
                onChange={(e) => setFocusType(e.target.value as 'technical' | 'hr' | 'mixed')}
              >
                <option value="mixed">Mixed (Tech + HR)</option>
                <option value="technical">Technical Only</option>
                <option value="hr">HR / Behavioral</option>
              </select>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction === 'mock-gen'}
                onClick={() => void handleGenerateMockInterview()}
              >
                {busyAction === 'mock-gen' ? 'Generating...' : 'Generate Questions'}
              </button>
            </div>

            {state.mockInterview && (
              <div aria-live="polite">
                {state.mockInterview.notice && (
                  <div className="alert alert-warning">{state.mockInterview.notice}</div>
                )}
                <div className="form-field">
                  <label htmlFor="mock-q-select">Select Question to Answer</label>
                  <select
                    id="mock-q-select"
                    className="select"
                    value={selectedMockQ}
                    onChange={(e) => setSelectedMockQ(e.target.value)}
                  >
                    {state.mockInterview.data.questions.map((q) => (
                      <option key={q.id} value={q.question}>
                        [{q.category.toUpperCase()}] {q.question}
                      </option>
                    ))}
                  </select>
                </div>

                <form onSubmit={(e) => void handleEvaluateMockAnswer(e)}>
                  <div className="form-field">
                    <label htmlFor="mock-answer">Your Answer</label>
                    <textarea
                      id="mock-answer"
                      className="textarea"
                      maxLength={4000}
                      placeholder="Write your structured interview response..."
                      value={mockAnswer}
                      onChange={(e) => setMockAnswer(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyAction === 'mock-eval' || !mockAnswer.trim()}
                  >
                    {busyAction === 'mock-eval' ? 'Evaluating...' : 'Evaluate Answer'}
                  </button>
                </form>
              </div>
            )}

            {state.answerEvaluation && (
              <div style={{ marginTop: '1rem' }} aria-live="polite">
                {state.answerEvaluation.notice && (
                  <div className="alert alert-warning">{state.answerEvaluation.notice}</div>
                )}
                <div className="pill-list">
                  <span className="badge badge-primary">
                    Correctness: {state.answerEvaluation.data.correctnessScore}/10
                  </span>
                  <span className="badge badge-primary">
                    Clarity: {state.answerEvaluation.data.clarityScore}/10
                  </span>
                  <span className="badge badge-primary">
                    Completeness: {state.answerEvaluation.data.completenessScore}/10
                  </span>
                </div>
                <p>{state.answerEvaluation.data.overallFeedback}</p>
                <ul>
                  {state.answerEvaluation.data.improvementSuggestions.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'chat' && (
        <div className="card">
          <h2>AI Career &amp; Placement Chatbot</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Scoped to career, technical study, and placement prep. Conversation history stays in
            browser memory (last 10 turns). Responses are <strong>AI-generated</strong>; fallback
            content appears only when AI is unavailable.
          </p>

          {state.lastChatMeta?.notice && (
            <div className="alert alert-warning">{state.lastChatMeta.notice}</div>
          )}

          <div className="chat-box" aria-live="polite">
            {state.chatHistory.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>
                Ask a question like &quot;What should I study for a backend role?&quot; or &quot;How
                can I improve my SQL?&quot;
              </p>
            ) : (
              state.chatHistory.map((turn, i) => (
                <div
                  key={`${turn.role}-${i}`}
                  className={`chat-msg ${turn.role === 'user' ? 'chat-user' : 'chat-assistant'}`}
                >
                  <div>{turn.content}</div>
                  {turn.timestamp && (
                    <time dateTime={turn.timestamp}>
                      {new Date(turn.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  )}
                  {turn.role === 'assistant' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label="Copy assistant message"
                      onClick={() => void navigator.clipboard?.writeText(turn.content)}
                    >
                      Copy
                    </button>
                  )}
                </div>
              ))
            )}
            {busyAction === 'chat' && (
              <div className="chat-msg chat-assistant" role="status">
                Campus360 is typing...
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleSendChat(e)} style={{ display: 'flex', gap: '0.5rem' }}>
            <label htmlFor="chat-input" className="sr-only">
              Ask career question
            </label>
            <input
              id="chat-input"
              className="input"
              maxLength={1500}
              placeholder="Ask about roles, skills, or placement prep..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busyAction === 'chat' || !chatInput.trim()}
            >
              {busyAction === 'chat' ? 'Thinking...' : 'Send'}
            </button>
          </form>

          {state.lastChatMeta && state.lastChatMeta.suggestedFollowUps.length > 0 && (
            <div className="pill-list" style={{ marginTop: '0.75rem' }}>
              {state.lastChatMeta.suggestedFollowUps.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setChatInput(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'report' && (
        <div className="card">
          <h2>Email My Weekly Progress Report</h2>
          <p style={{ color: 'var(--text-muted)' }}>
            Sends your current readiness score, completed skills, quiz accuracy, and roadmap
            progress directly to your authenticated email (<strong>{state.user?.email}</strong>).
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busyAction === 'weekly-report'}
            onClick={() => void handleSendWeeklyReport()}
          >
            {busyAction === 'weekly-report' ? 'Sending...' : 'Email My Progress Report'}
          </button>
        </div>
      )}
    </div>
  );
}
