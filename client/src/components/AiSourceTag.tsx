import React from 'react';

interface AiSourceTagProps {
  source: 'gemini' | 'fallback';
}

export function AiSourceTag({ source }: AiSourceTagProps) {
  return (
    <p className="ai-source" aria-label="AI content source">
      Source: {source === 'gemini' ? 'Gemini' : 'Campus360 guidance engine'}
    </p>
  );
}
