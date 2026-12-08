// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CohortAnalytics } from '@shared/index.js';
import OfficerDashboard from '../../client/src/pages/OfficerDashboard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OfficerDashboard', () => {
  it('exposes accessible, read-only analytics controls in demo mode', async () => {
    const analytics: CohortAnalytics = {
      totalStudents: 0,
      averageReadinessOverall: 0,
      averageReadinessByRole: [],
      topSkillGaps: [],
      readinessDistribution: [],
      progressTrend: [],
      source: 'demo',
      warnings: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(analytics), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <main>
        <OfficerDashboard token="demo-token" demoMode onEmailPreview={() => undefined} />
      </main>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(screen.getByText('Read-only demo analytics. No cohort data is saved.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Load Demo Cohort' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Placement Announcements' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Interview Notifications/ })).toBeNull();
    expect(
      (
        await axe(container, {
          rules: { 'color-contrast': { enabled: false } },
        })
      ).violations,
    ).toHaveLength(0);
  });
});
