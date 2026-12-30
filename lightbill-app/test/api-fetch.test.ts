/** Every page talks to the server through apiFetch; these rules hold for all of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import { clearLoadFailures } from '@/lib/load-failures';
import * as failures from '@/lib/load-failures';

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const server = vi.fn<typeof fetch>();
beforeEach(() => { server.mockReset(); vi.stubGlobal('fetch', server); clearLoadFailures(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a second click while the first is on its way', () => {
  it('sends the change once and answers both', async () => {
    let finish!: (r: Response) => void;
    server.mockImplementation(() => new Promise((r) => { finish = r; }));
    const save = () => apiFetch('/api/x', { method: 'POST', body: '{"a":1}' }).then((r) => r.json());
    const both = Promise.all([save(), save()]);
    finish(answer(200, { id: 7 }));
    expect(await both).toEqual([{ id: 7 }, { id: 7 }]);
    expect(server).toHaveBeenCalledTimes(1);
  });

  it('sends it again once the first has finished, and other changes at any time', async () => {
    server.mockImplementation(async () => answer(200));
    await apiFetch('/api/x', { method: 'POST', body: '1' });
    await apiFetch('/api/x', { method: 'POST', body: '1' });
    await Promise.all([apiFetch('/api/x', { method: 'POST', body: '2' }), apiFetch('/api/x', { method: 'DELETE', body: '2' }), apiFetch('/api/x'), apiFetch('/api/x')]);
    expect(server).toHaveBeenCalledTimes(6);
  });

  it('can be tried again after the connection broke', async () => {
    server.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(200));
    await expect(apiFetch('/api/x', { method: 'POST', body: '1' })).rejects.toThrow();
    expect((await apiFetch('/api/x', { method: 'POST', body: '1' })).ok).toBe(true);
  });
});

describe('data that could not be loaded', () => {
  const failed = () => failures.hasLoadFailures();
  it('is noted until it loads after all', async () => {
    server.mockResolvedValueOnce(answer(500));
    await apiFetch('/api/invoices?page=1');
    expect(failed()).toBe(true);
    server.mockResolvedValueOnce(answer(200));
    await apiFetch('/api/invoices?page=1');
    expect(failed()).toBe(false);
  });

  it('is noted when the server cannot be reached', async () => {
    server.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(apiFetch('/api/invoices')).rejects.toThrow();
    expect(failed()).toBe(true);
  });

  it('leaves out refusals, failed changes, and equipment that is offline', async () => {
    server.mockImplementation(async (url) => answer(String(url).includes('denied') ? 403 : 500));
    await apiFetch('/api/denied');
    await apiFetch('/api/invoices', { method: 'POST', body: '{}' });
    await apiFetch('/api/routers/r1/traffic?interface=ether1');
    expect(failed()).toBe(false);
  });
});
