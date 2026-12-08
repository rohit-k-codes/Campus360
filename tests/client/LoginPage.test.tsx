// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../../client/src/pages/LoginPage';

describe('LoginPage', () => {
  it('renders an accessible sign-in heading and email input', () => {
    render(<LoginPage demoMode={false} onAuthenticated={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Sign in to Campus360' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });
});
