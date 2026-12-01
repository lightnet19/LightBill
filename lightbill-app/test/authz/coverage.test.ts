import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { ROUTE_POLICY } from '@/lib/route-policy';
import { listRoutes, METHODS } from './routes';

/**
 * Every exported route handler must have an entry in ROUTE_POLICY, and every
 * entry must correspond to a real handler. Staff-guarded handlers must call
 * requireStaff with the documented Action.
 */
describe('route policy coverage', () => {
  const routes = listRoutes();

  it.each(routes)('$route has a policy for each handler', ({ route, file }) => {
    const src = fs.readFileSync(file, 'utf8');
    const exported = METHODS.filter((m) => new RegExp(`export\\s+async\\s+function\\s+${m}\\b`).test(src));
    const policy = ROUTE_POLICY[route];
    expect(policy, `missing ROUTE_POLICY entry for ${route}`).toBeDefined();
    expect(Object.keys(policy!).sort()).toEqual([...exported].sort());
  });

  it('has no policy entries for routes that do not exist', () => {
    const existing = new Set(routes.map((r) => r.route));
    const stale = Object.keys(ROUTE_POLICY).filter((r) => !existing.has(r));
    expect(stale).toEqual([]);
  });

  it.each(routes)('$route enforces documented staff actions', ({ route, file }) => {
    const src = fs.readFileSync(file, 'utf8');
    for (const policy of Object.values(ROUTE_POLICY[route] ?? {})) {
      if (policy?.kind === 'staffAnyOf') {
        for (const action of policy.actions) expect(src).toContain(`Action.${action}`);
      }
      if (policy?.kind === 'staff') {
        expect(src, `${route} should call requireStaff(..., Action.${policy.action})`).toContain(`Action.${policy.action}`);
      }
    }
  });

  it('no route uses ad-hoc admin role comparisons', () => {
    const offenders = routes.filter(({ file }) => /role\s*[!=]==\s*'admin'/.test(fs.readFileSync(file, 'utf8')));
    expect(offenders.map((r) => r.route)).toEqual([]);
  });
});
