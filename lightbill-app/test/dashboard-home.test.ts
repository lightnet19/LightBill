/** What the dashboard home shows to whom, and how it words a moment. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import * as dashboard from '@/app/api/dashboard/route';
import { timeAgo } from '@/lib/api';
import { staffToken } from './helpers/auth';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';

let id = '';
beforeAll(async () => {
  const owner = await prisma.staff.findFirstOrThrow({ where: { tenantId: FX.tenantId, role: 'owner' } });
  id = (await prisma.activityLog.create({ data: { tenantId: FX.tenantId, staffId: owner.id, action: 'mitra_deposit', detail: 'Top Up saldo mitra Kios: Rp 500.000', createdAt: new Date('2199-01-01') } })).id;
});
afterAll(() => prisma.activityLog.deleteMany({ where: { id } }));

describe('the activity feed', () => {
  it.each(['teknisi', 'kasir'] as const)('is not for a %s, who may not read the log', async (role) => {
    const res = await call(dashboard.GET, '/api/dashboard', { token: await staffToken(role) });
    expect(res.status).toBe(200);
    expect(res.json.recentLogs).toBeNull();
    expect(JSON.stringify(res.json)).not.toContain('500.000');
  });

  it.each(['owner', 'admin', 'noc'] as const)('is shown to a %s', async (role) => {
    const res = await call(dashboard.GET, '/api/dashboard', { token: await staffToken(role) });
    expect(res.json.recentLogs.map((l: { id: string }) => l.id)).toContain(id);
  });
});

describe('a moment in words', () => {
  it('follows the language', () => {
    const before = (seconds: number) => new Date(Date.now() - seconds * 1000);
    expect([timeAgo(before(5)), timeAgo(before(120)), timeAgo(before(7200)), timeAgo(before(172800))])
      .toEqual(['Baru saja', '2 menit lalu', '2 jam lalu', '2 hari lalu']);
    expect([timeAgo(before(5), 'en'), timeAgo(before(120), 'en'), timeAgo(before(7200), 'en'), timeAgo(before(172800), 'en')])
      .toEqual(['Just now', '2 min ago', '2 h ago', '2 d ago']);
  });
});
