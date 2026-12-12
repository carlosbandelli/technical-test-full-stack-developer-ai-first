import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';

const PLAIN_NAME = 'session';
// `__Host-` makes the browser itself refuse the cookie unless it is Secure, Path=/ and has no
// Domain: a sibling subdomain cannot overwrite it (cookie tossing). Needs HTTPS, hence the opt-in.
const HOST_NAME = '__Host-session';

/**
 * Secure in production; `COOKIE_SECURE=true` forces it elsewhere (e.g. dev behind a TLS proxy),
 * `COOKIE_SECURE=false` opts out outside production only (plain-http local dev).
 */
export function isSecureCookie(): boolean {
  const flag = process.env.COOKIE_SECURE;
  const production = process.env.NODE_ENV === 'production';
  // The plain `session` cookie is for local http only: without the __Host- prefix a sibling
  // subdomain can overwrite it (cookie tossing), so production refuses to run that way. A plain
  // Error (not BffError): it is a deployment mistake, answered as a logged 500.
  if (production && flag === 'false') {
    throw new Error('COOKIE_SECURE=false is not allowed when NODE_ENV=production');
  }
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return production;
}

const nameFor = (secure: boolean): string => (secure ? HOST_NAME : PLAIN_NAME);

// What the API issues (also the shape the session grant is validated against) is a JWT-like token. Next decodes percent-escapes in cookie values, so a
// crafted `%0d%0a` would otherwise reach Headers.set and throw on every request; anything outside
// this alphabet is treated as no session at all.
export const SESSION_VALUE = /^[A-Za-z0-9._-]{1,4096}$/;

export function readSessionCookie(request: NextRequest): string | undefined {
  const value = request.cookies.get(nameFor(isSecureCookie()))?.value;
  return value !== undefined && SESSION_VALUE.test(value) ? value : undefined;
}

// No `domain` attribute, ever: host-only is what gives each tenant subdomain its own session.
export function setSessionCookie(
  response: NextResponse,
  value: string,
  maxAgeSeconds: number,
): void {
  const secure = isSecureCookie();
  response.cookies.set(nameFor(secure), value, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookies(response: NextResponse): void {
  const secure = isSecureCookie();
  response.cookies.set(nameFor(secure), '', {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 0,
  });
  // A deployment that switched to Secure must not leave the old plain cookie alive.
  if (secure) {
    response.cookies.set(PLAIN_NAME, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
  }
}
