# @smash/web

Next.js (App Router) front end and BFF. Structure:

- `src/app/` thin routes + BFF Route Handlers (`app/api`, task 9.2). Imports a feature only through its `index.ts`.
- `src/features/<name>/` `hooks/` (container) + `components/` (presentation) + `api.ts`. Components never import `hooks/` or `api.ts`
  (dependency-cruiser rule `feature-components-presentational`); a feature is reached only via its `index.ts`.
- `src/shared/` `lib/api-client` (browser, same-origin `/api/*` only), `config/server-env.ts` (server-only, `API_URL`), `security/csp.ts`.
- `src/proxy.ts` sets the per-request nonce CSP (Next 16 name of `middleware.ts`); static headers live in `next.config.ts`.

Configuration (see `.env.example`):

- `API_URL` (server only, required): where the BFF reaches the API. The browser never learns it.
- `COOKIE_SECURE` (optional): the session cookie is `__Host-session` + `Secure` in production and plain `session` otherwise.
  `true` forces Secure; `false` (local HTTP only) is refused when `NODE_ENV=production`.
- `TRUSTED_PROXY_HOPS` (optional, default `0`): number of trusted reverse proxies in front of Next.js. With `0`, the incoming
  `X-Forwarded-For`/`-Proto` are ignored (a browser could forge them) and the API receives no client IP, so its per-IP limits
  see the whole web tier as one client. With `N > 0` the Nth `X-Forwarded-For` entry from the right is forwarded; only valid
  when the web port is reachable solely through those proxies.
- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL` (optional, dev only; adds its origin to the CSP `connect-src`).
