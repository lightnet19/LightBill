import { describe, it, expect } from 'vitest';
import * as changelog from '@/app/api/changelog/route';

describe('changelog API', () => {
  it('parses the current CHANGELOG, keeping breaking changes separate from security', async () => {
    const res = await changelog.GET();
    const { versions } = await res.json();
    const v5 = versions.find((v: { version: string }) => v.version === '5.0.0');
    expect(v5).toBeTruthy();
    expect(v5.breaking.length).toBeGreaterThan(5);
    expect(v5.added.length).toBeGreaterThan(0);
    expect(v5.security.some((s: string) => /AI Agent API key/.test(s))).toBe(false);
    expect(v5.breaking.some((s: string) => /AI Agent API key/.test(s))).toBe(true);
  });
});
