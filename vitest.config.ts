import { defineConfig } from 'vitest/config';

// Two projects keep the fast unit suite free of infrastructure: integration tests
// (*.int.test.*) will need the Firebase emulators and Redis, so they never run in `npm test`.
// The integration project runs under `firebase emulators:exec` (see `test:integration`).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['{backend,web}/src/**/*.test.{ts,tsx}', 'tools/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/*.int.test.{ts,tsx}'],
        },
      },
      {
        test: {
          name: 'integration',
          // firebase/ holds the Firestore security-rules tests (task 2.1).
          include: ['{backend,web}/src/**/*.int.test.{ts,tsx}', 'firebase/**/*.int.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
  },
});
