// @vitest-environment jsdom
import React, { useState } from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProgressExport } from '@shared/index.js';
import { StudentWorkspace } from '../../client/src/pages/StudentWorkspace';
import { createInitialState, type AppMemoryState } from '../../client/src/state/useAppState';

afterEach(cleanup);

function WorkspaceHarness({ initialState }: { initialState: AppMemoryState }) {
  const [state, setState] = useState(initialState);
  const buildProgressExport = (): ProgressExport => ({
    schemaVersion: 1,
    exportedAt: '2026-12-08T00:00:00.000Z',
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

  return (
    <main>
      <StudentWorkspace
        state={state}
        setState={setState}
        buildProgressExport={buildProgressExport}
        appendChatExchange={() => undefined}
        onEmailPreview={() => undefined}
      />
    </main>
  );
}

describe('StudentWorkspace', () => {
  it('supports onboarding and all tabs accessibly, including contextual fallback results', async () => {
    const initialState = createInitialState();
    initialState.resumeFeedback = {
      source: 'fallback',
      data: {
        summary: 'Prioritize the missing role skills in the available study window.',
        strengths: ['SQL'],
        missingTechnicalKeywords: ['Node.js'],
        resumeImprovements: ['Add a project example for Node.js.'],
        projectIdeas: [],
      },
    };
    const { container } = render(<WorkspaceHarness initialState={initialState} />);
    const progressNavigation = screen.getByRole('navigation', { name: 'Campus360 progress' });

    expect(
      screen.getByRole('complementary', { name: 'First-run guided onboarding' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('complementary', { name: 'First-run guided onboarding' })).toBeNull();

    const tabs = [
      ['Profile', 'Profile & Resume'],
      ['Role', 'Role & Gap Analysis'],
      ['Roadmap', 'Career Roadmap'],
      ['Practice', 'Practice & Mock Interview'],
      ['Chatbot', 'Career Chatbot'],
      ['Report', 'Progress Report'],
    ] as const;

    for (const [tab, heading] of tabs) {
      fireEvent.click(within(progressNavigation).getByRole('button', { name: tab }));
      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
      expect(
        (
          await axe(container, {
            rules: { 'color-contrast': { enabled: false } },
          })
        ).violations,
      ).toHaveLength(0);
    }

    fireEvent.click(within(progressNavigation).getByRole('button', { name: 'Role' }));
    expect(screen.getByText('Source: Campus360 guidance engine')).toBeInTheDocument();
    expect(container.querySelector('.alert-warning')).toBeNull();
  });
});
