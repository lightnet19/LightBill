import fs from 'fs';
import path from 'path';

export const API_DIR = path.resolve(__dirname, '../../src/app/api');
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** All route files as { route: '/api/x/[id]', file: absolute path }. */
export function listRoutes(): { route: string; file: string }[] {
  const out: { route: string; file: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'route.ts') {
        const rel = path.relative(API_DIR, path.dirname(full)).split(path.sep).join('/');
        out.push({ route: `/api/${rel}`, file: full });
      }
    }
  };
  walk(API_DIR);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}

/** Replace dynamic segments with placeholder values. */
export function concreteUrl(route: string) {
  const params: Record<string, string | string[]> = {};
  const url = route.replace(/\[(\.\.\.)?(\w+)\]/g, (_, rest, name) => {
    params[name] = rest ? ['nonexistent-id'] : 'nonexistent-id';
    return 'nonexistent-id';
  });
  return { url, params };
}
