# @smash/web

Next.js (App Router) front end and BFF. Structure:

- `src/app/` thin routes + BFF Route Handlers (`app/api`, task 9.2). Imports a feature only through its `index.ts`.
- `src/features/<name>/` `hooks/` (container) + `components/` (presentation) + `api.ts`. Components never import `hooks/` or `api.ts`
  (dependency-cruiser rule `feature-components-presentational`); a feature is reached only via its `index.ts`.
- `src/shared/` `lib/api-client` (browser, same-origin `/api/*` only), `config/server-env.ts` (server-only, `API_URL`), `security/csp.ts`.
- `src/proxy.ts` sets the per-request nonce CSP (Next 16 name of `middleware.ts`); static headers live in `next.config.ts`.

Configuration: `API_URL` (server only, required) and `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL` (optional, dev only; adds
its origin to the CSP `connect-src`). The browser never learns the API URL.
