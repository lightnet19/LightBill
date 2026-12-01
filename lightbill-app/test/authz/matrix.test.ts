import { describe, it, expect, beforeAll } from 'vitest';
import { ROUTE_POLICY, type Method } from '@/lib/route-policy';
import { ROLE_PERMISSIONS, STAFF_ROLES } from '@/lib/permissions';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { ROLES, type Role } from '../setup/constants';
import { listRoutes, concreteUrl } from './routes';

/**
 * Role matrix: for every staff/reseller-guarded handler, unauthenticated
 * requests get 401, roles without the permission get 401/403, and (for GET
 * handlers, which have no side effects) roles with the permission are let
 * through the guard.
 */
const files = new Map(listRoutes().map((r) => [r.route, r.file]));
const cases: { route: string; method: Method; allowed: Role[] }[] = [];
for (const [route, methods] of Object.entries(ROUTE_POLICY)) {
  for (const [method, policy] of Object.entries(methods) as [Method, NonNullable<(typeof methods)[Method]>][]) {
    let allowed: Role[] | null = null;
    if (policy.kind === 'staff') allowed = ROLES.filter((r) => ROLE_PERMISSIONS[r].includes(policy.action));
    else if (policy.kind === 'staffAnyOf') allowed = ROLES.filter((r) => policy.actions.some((a) => ROLE_PERMISSIONS[r].includes(a)));
    else if (policy.kind === 'anyStaff') allowed = ROLES.filter((r) => (STAFF_ROLES as readonly string[]).includes(r));
    else if (policy.kind === 'reseller') allowed = ['reseller'];
    if (allowed) cases.push({ route, method, allowed });
  }
}

const tokens = {} as Record<Role, string>;
beforeAll(async () => {
  for (const role of ROLES) tokens[role] = await staffToken(role);
});

describe.each(cases)('$method $route', ({ route, method, allowed }) => {
  const load = async () => {
    const mod = await import(/* @vite-ignore */ files.get(route)!);
    return mod[method];
  };
  const { url, params } = concreteUrl(route);

  it('rejects unauthenticated requests', async () => {
    const r = await call(await load(), url, { method, params });
    expect(r.status).toBe(401);
  });

  it.each(ROLES.filter((r) => !allowed.includes(r)))('denies %s', async (role) => {
    const r = await call(await load(), url, { method, params, token: tokens[role] });
    expect([401, 403]).toContain(r.status);
  });

  if (method === 'GET') {
    it.each(allowed)('lets %s through the guard', async (role) => {
      const r = await call(await load(), url, { method, params, token: tokens[role] });
      expect([401, 403]).not.toContain(r.status);
    });
  }
});
