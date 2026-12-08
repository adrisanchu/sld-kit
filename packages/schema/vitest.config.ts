import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Until the validators and the conformance suite move in (plan phases 2–4).
    passWithNoTests: true
  }
});
