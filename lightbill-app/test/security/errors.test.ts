import { describe, it, expect, vi } from 'vitest';
import { serverError } from '@/lib/http';
import { call } from '../helpers/request';
import { clientToken } from '../helpers/auth';
import prisma from '@/lib/prisma';
import * as clientChat from '@/app/api/client/chat/route';

describe('SEC-L02 error responses', () => {
  it('serverError hides details and returns a log reference', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = serverError(new Error('SQLITE_ERROR: no such column "secret"'), 'test');
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).not.toContain('SQLITE');
    expect(body.ref).toMatch(/^[0-9a-f]{8}$/);
    expect(String(spy.mock.calls[0][0])).toContain(body.ref);
    spy.mockRestore();
  });

  it('customer-facing routes do not return internal error details', async () => {
    const original = prisma.chatConversation.findFirst;
    prisma.chatConversation.findFirst = (async () => { throw new Error('connect ECONNREFUSED 10.0.0.5:5432'); }) as unknown as typeof original;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await call(clientChat.GET, '/api/client/chat', { token: await clientToken() }).finally(() => { prisma.chatConversation.findFirst = original; });
    expect(r.status).toBe(500);
    expect(r.text).not.toContain('ECONNREFUSED');
    errSpy.mockRestore();
  });
});
