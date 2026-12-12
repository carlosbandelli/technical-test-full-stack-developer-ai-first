import react from '@vitejs/plugin-react';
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
          include: ['{backend,web}/src/**/*.test.ts', 'tools/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/*.int.test.{ts,tsx}'],
        },
      },
      {
        // Component tests need a DOM and the JSX transform; kept apart so backend and logic
        // tests stay on the fast node environment. Run together with `unit` by `npm test`.
        plugins: [react()],
        test: {
          name: 'unit-web',
          environment: 'jsdom',
          include: ['web/src/**/*.test.tsx'],
          exclude: ['**/node_modules/**', '**/*.int.test.tsx'],
          setupFiles: ['web/vitest.setup.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          // firebase/ holds the Firestore security-rules tests (task 2.1).
          include: ['{backend,web}/src/**/*.int.test.{ts,tsx}', 'firebase/**/*.int.test.ts'],
          exclude: ['**/node_modules/**'],
          // One file at a time: every file shares the same emulators (Auth users, Firestore data)
          // and several start their own Redis container. Running them in parallel made timing-
          // sensitive tests flaky (2 s history write deadline, 200 ms Redis command timeout,
          // listUsers-based seed checks) without testing anything the app actually does.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
