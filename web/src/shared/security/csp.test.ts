import { describe, expect, it } from 'vitest';
import { buildCsp, generateNonce } from './csp';

const directive = (csp: string, name: string): string[] =>
  (csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '').split(' ').slice(1);

describe('buildCsp', () => {
  it('is strict in production: nonce + strict-dynamic, no unsafe-*, self-only connect', () => {
    const csp = buildCsp({ nonce: 'abc', isDev: false });
    expect(directive(csp, 'default-src')).toEqual(["'self'"]);
    expect(directive(csp, 'script-src')).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
    expect(directive(csp, 'style-src')).toEqual(["'self'", "'nonce-abc'"]);
    expect(directive(csp, 'connect-src')).toEqual(["'self'"]);
    expect(directive(csp, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(csp, 'object-src')).toEqual(["'none'"]);
    expect(csp).not.toContain('unsafe');
  });

  it('relaxes only script eval and inline styles in development', () => {
    const csp = buildCsp({ nonce: 'abc', isDev: true });
    expect(directive(csp, 'script-src')).toContain("'unsafe-eval'");
    expect(directive(csp, 'style-src')).toContain("'unsafe-inline'");
  });

  it('adds only the origin of the Firebase Auth emulator to connect-src', () => {
    const csp = buildCsp({
      nonce: 'abc',
      isDev: true,
      authEmulatorUrl: 'http://127.0.0.1:9099/identitytoolkit/path',
    });
    expect(directive(csp, 'connect-src')).toEqual(["'self'", 'http://127.0.0.1:9099']);
  });

  it('ignores a malformed or empty emulator URL (fail closed)', () => {
    for (const authEmulatorUrl of ['not a url', '', undefined]) {
      expect(
        directive(buildCsp({ nonce: 'abc', isDev: true, authEmulatorUrl }), 'connect-src'),
      ).toEqual(["'self'"]);
    }
  });
});

describe('generateNonce', () => {
  it('is base64 of 16 bytes and differs per call', () => {
    const a = generateNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(generateNonce()).not.toBe(a);
  });
});
