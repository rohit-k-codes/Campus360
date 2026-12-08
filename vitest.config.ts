import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'server/src/core/**/*.ts',
        'server/src/services/**/*.ts',
        'server/src/middleware/**/*.ts',
        'shared/src/**/*.ts',
      ],
      exclude: ['**/*.d.ts', '**/index.ts'],
      thresholds: {
        statements: 90,
        branches: 70,
        functions: 90,
        lines: 90,
        'server/src/core/**': {
          statements: 95,
        },
        'server/src/services/ai/**': {
          statements: 95,
        },
        'server/src/services/auth/**': {
          statements: 95,
        },
        'server/src/services/email/**': {
          statements: 95,
        },
        'shared/src/**': {
          statements: 95,
        },
      },
    },
  },
});
