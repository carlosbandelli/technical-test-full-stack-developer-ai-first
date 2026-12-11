import type { FastifyRequest } from 'fastify';
import type { TenantId } from '../kernel/index.js';
import { HttpError } from './http-error.js';

// The request-scoped identity routes read. The auth plugin (task 3.3) verifies the session and
// decorates the request; routes never derive the tenant from body, query or headers, so a client
// cannot ask for another tenant's data. The shape is structural (not imported from a module) so
// the auth plugin does not depend on `suggestions`; a TenantSnapshot is assignable to `tenant`.
export interface TenantContext {
  readonly tenant: {
    readonly id: TenantId;
    readonly configVersion: string;
    readonly brandVoice: string;
    readonly tone: string;
    readonly monthlyQuota: number;
  };
  readonly userId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    tenantContext: TenantContext | undefined;
  }
}

// Fails closed: with no auth plugin registered there is no default tenant to fall back to.
export function requireTenantContext(request: FastifyRequest): TenantContext {
  const context = request.tenantContext;
  if (context === undefined) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication is required');
  }
  return context;
}
