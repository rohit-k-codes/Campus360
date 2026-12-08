// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../../client/src/pages/LoginPage';

describe('LoginPage', () => {
  it('renders an accessible sign-in heading and email input', async () => {
    const { container } = render(<LoginPage demoLoginEnabled={false} onAuthenticated={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Sign in to Campus360' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try the demo (no sign-in)' })).toBeNull();
    expect(
      (
        await axe(container, {
          rules: { 'color-contrast': { enabled: false } },
        })
      ).violations,
    ).toHaveLength(0);
  });

  it('shows the accessible demo action and no-send note when enabled', () => {
    render(<LoginPage demoLoginEnabled onAuthenticated={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Try the demo (no sign-in)' })).toBeInTheDocument();
    expect(screen.getByText('Sample data, emails are previewed, not sent.')).toBeInTheDocument();
  });
});
