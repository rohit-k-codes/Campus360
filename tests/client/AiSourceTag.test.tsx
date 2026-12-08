// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it } from 'vitest';
import { AiSourceTag } from '../../client/src/components/AiSourceTag';

afterEach(cleanup);

describe('AI source label', () => {
  it('identifies fallback content neutrally and accessibly', async () => {
    const { container } = render(<AiSourceTag source="fallback" />);

    expect(screen.getByLabelText('AI content source')).toHaveTextContent(
      'Source: Campus360 guidance engine',
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('.alert-warning, .badge-warning')).toBeNull();
    expect(
      (
        await axe(container, {
          rules: { 'color-contrast': { enabled: false } },
        })
      ).violations,
    ).toHaveLength(0);
  });

  it('identifies Gemini content without using an alert', () => {
    const { container } = render(<AiSourceTag source="gemini" />);

    expect(screen.getByLabelText('AI content source')).toHaveTextContent('Source: Gemini');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
