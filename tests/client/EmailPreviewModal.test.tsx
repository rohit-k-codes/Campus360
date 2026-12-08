// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EmailPreview } from '@shared/index.js';
import { EmailPreviewModal } from '../../client/src/components/EmailPreviewModal';

afterEach(cleanup);

const preview: EmailPreview = {
  subject: 'Demo reminder',
  recipients: ['d***@demo.invalid'],
  text: 'Study SQL joins this week.',
  html: '<script>not executed</script>',
};

describe('EmailPreviewModal', () => {
  it('labels the unsent preview, masks recipients, and exposes body text accessibly', async () => {
    const { container } = render(<EmailPreviewModal preview={preview} onClose={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Demo preview, not sent' })).toBeInTheDocument();
    expect(screen.getByText('d***@demo.invalid')).toBeInTheDocument();
    expect(screen.getByText('Study SQL joins this week.')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(
      (
        await axe(container, {
          rules: { 'color-contrast': { enabled: false } },
        })
      ).violations,
    ).toHaveLength(0);
  });

  it('closes on Escape and restores focus to the previously active control', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();

    const { unmount } = render(<EmailPreviewModal preview={preview} onClose={onClose} />);
    expect(screen.getByRole('button', { name: 'Close preview' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByText('HTML preview source')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
