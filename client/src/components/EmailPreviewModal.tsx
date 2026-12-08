import React, { useEffect, useRef } from 'react';
import type { EmailPreview } from '@shared/index.js';

interface EmailPreviewModalProps {
  preview: EmailPreview;
  onClose: () => void;
}

export function EmailPreviewModal({ preview, onClose }: EmailPreviewModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute('disabled'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop">
      <div
        ref={dialogRef}
        className="email-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-preview-title"
        tabIndex={-1}
      >
        <header className="email-preview-header">
          <h2 id="email-preview-title">Demo preview, not sent</h2>
          <button ref={closeButtonRef} type="button" className="btn" onClick={onClose}>
            Close preview
          </button>
        </header>
        <dl>
          <dt>Subject</dt>
          <dd>{preview.subject}</dd>
          <dt>Recipients (masked)</dt>
          <dd>
            {preview.recipients.length ? preview.recipients.join(', ') : 'No valid recipients'}
          </dd>
        </dl>
        <section>
          <h3>Message body</h3>
          <pre className="email-preview-body">{preview.text}</pre>
        </section>
        <details>
          <summary>HTML preview source</summary>
          <pre className="email-preview-body">{preview.html}</pre>
        </details>
        {preview.calendarPreview && (
          <details>
            <summary>Calendar invite (.ics) preview</summary>
            <pre className="email-preview-body">{preview.calendarPreview}</pre>
          </details>
        )}
      </div>
    </div>
  );
}
