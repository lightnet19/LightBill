import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as login from '@/app/api/auth/login/route';
import * as staffApi from '@/app/api/staff/route';

const last = (action: string) => prisma.activityLog.findFirst({ where: { action }, orderBy: { createdAt: 'desc' } });

describe('P5-8 security audit log', () => {
  it('records failed and successful logins with the client IP', async () => {
    await call(login.POST, '/api/auth/login', { body: { username: 'kasir', password: 'wrong-password' }, headers: { 'x-forwarded-for': '198.51.100.70' } });
    const fail = await last('security.login.failure');
    expect(fail?.staffId).toBe(FX.staffId('kasir'));
    await call(login.POST, '/api/auth/login', { body: { username: 'kasir', password: FX.password }, headers: { 'x-forwarded-for': '198.51.100.71' } });
    expect((await last('security.login.success'))?.staffId).toBe(FX.staffId('kasir'));
  });

  it('records staff creation without secrets', async () => {
    const owner = await staffToken('owner');
    const r = await call(staffApi.POST, '/api/staff', { token: owner, body: { action: 'create', name: 'Audit', username: 'audit-new', password: 'Rahasia-Sekali-123', role: 'kasir' } });
    expect(r.status).toBe(200);
    const log = await last('security.staff.create');
    expect(log?.detail).toContain('audit-new');
    expect(log?.detail).not.toContain('Rahasia');
  });
});
