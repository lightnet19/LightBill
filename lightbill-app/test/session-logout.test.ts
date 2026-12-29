/** A renewal of the session must never undo a logout. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiFetch, logout, rememberSession } from '@/lib/api';

const store = new Map<string, string>();
const sent: string[] = [];
let answerRefresh = () => {};

beforeEach(() => {
  store.clear();
  sent.length = 0;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    sent.push(url);
    if (url !== '/api/auth/refresh') return Promise.resolve(new Response('{}'));
    return new Promise<Response>((resolve) => { answerRefresh = () => resolve(new Response('{}')); });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('staff session in the browser', () => {
  it('logs out only after a renewal in flight has answered', async () => {
    await apiFetch('/api/dashboard'); // an old session: renews in the background
    expect(sent).toContain('/api/auth/refresh');
    const done = logout();
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).not.toContain('/api/auth/logout');
    answerRefresh();
    await done;
    expect(sent.at(-1)).toBe('/api/auth/logout');
  });

  it('does not renew a session that has just signed in', async () => {
    rememberSession({ role: 'admin' });
    await apiFetch('/api/dashboard');
    expect(sent).toEqual(['/api/dashboard']);
  });
});
