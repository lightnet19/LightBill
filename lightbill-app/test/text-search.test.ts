/** Search boxes ignore upper and lower case on both databases. */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { contains } from '@/lib/text-search';

afterEach(() => { vi.unstubAllEnvs(); });

describe('text search', () => {
  it('asks PostgreSQL to ignore case; SQLite does so by itself and does not know the option', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x@localhost/db');
    expect(contains('budi')).toEqual({ contains: 'budi', mode: 'insensitive' });
    vi.stubEnv('DATABASE_URL', 'file:./x.db');
    expect(contains('budi')).toEqual({ contains: 'budi' });
  });

  it('is what every search parameter goes through', () => {
    const api = path.resolve(__dirname, '../src/app/api');
    const routes = readdirSync(api, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('route.ts'));
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.filter((f) => /contains: (search|searchParam|q)\b/.test(readFileSync(path.join(api, f), 'utf8')))).toEqual([]);
  });
});
