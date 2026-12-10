import { defineConfig } from 'vitest/config';

// Two projects keep the fast unit suite free of infrastructure: integration tests
// (*.int.test.*) will need the Firebase emulators and Redis, so they never run in `npm test`.
// The integration project is legitimately empty until the first adapter task; task 2.1 removes
// --passWithNoTests from `test:integration` and wraps it in `firebase emulators:exec`.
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
