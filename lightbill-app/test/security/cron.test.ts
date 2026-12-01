import { describe, it, expect, afterEach } from 'vitest';
import prisma from '@/lib/prisma';
import { withCronLock } from '@/lib/cron-lock';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { TEST_CRON_SECRET } from '../setup/constants';
import * as invoicesApi from '@/app/api/invoices/route';
import * as ontHealth from '@/app/api/cron/ont-health/route';
import * as cronInvoices from '@/app/api/cron/invoices/route';

afterEach(() => { delete process.env.ALLOW_CRON_QUERY_SECRET; });

describe('BUG-03 one recurring invoice per period', () => {
  it('rejects a second recurring invoice for the same customer and period', async () => {
    await prisma.invoice.create({
      data: { tenantId: FX.tenantId, customerId: FX.customerActive, period: '2040-01', periodKey: '2040-01', amount: 1, status: 'terbit', dueDate: new Date() },
    });
    await expect(prisma.invoice.create({
      data: { tenantId: FX.tenantId, customerId: FX.customerActive, period: '2040-01', periodKey: '2040-01', amount: 1, status: 'terbit', dueDate: new Date() },
    })).rejects.toMatchObject({ code: 'P2002' });
    // One-off invoices (NULL periodKey) are still allowed in the same period.
    await prisma.invoice.create({
      data: { tenantId: FX.tenantId, customerId: FX.customerActive, period: '2040-01', amount: 1, status: 'terbit', dueDate: new Date() },
    });
  });

  it('concurrent bulk generation creates each invoice once', async () => {
    const admin = await staffToken('admin');
    const gen = () => call(invoicesApi.POST, '/api/invoices', {
      token: admin, body: { action: 'generate', period: '2041-05', dueDate: '2041-05-10' },
    });
    const results = await Promise.all([gen(), gen(), gen()]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const counts = await prisma.invoice.groupBy({ by: ['customerId'], where: { periodKey: '2041-05' }, _count: true });
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.every((c) => c._count === 1)).toBe(true);
  });
});

describe('cron lock', () => {
  it('runs a job only once at a time and releases the lock', async () => {
    let inside = 0, maxInside = 0;
    const job = () => withCronLock('test-job', 60_000, async () => {
      inside++; maxInside = Math.max(maxInside, inside);
      await new Promise((r) => setTimeout(r, 50));
      inside--;
      return 'done';
    });
    const results = await Promise.all([job(), job(), job()]);
    expect(results.filter((r) => r.ran).length).toBe(1);
    expect(maxInside).toBe(1);
    expect((await job()).ran).toBe(true);
  });

  it('takes over an expired lock', async () => {
    await prisma.cronLock.create({ data: { name: 'stale-job', lockedUntil: new Date(Date.now() - 1000) } });
    expect((await withCronLock('stale-job', 60_000, async () => 1)).ran).toBe(true);
  });
});

describe('P4-4 cron authentication', () => {
  it('accepts the Bearer secret on GET and POST (ont-health had GET only)', async () => {
    const h = { authorization: `Bearer ${TEST_CRON_SECRET}` };
    expect((await call(ontHealth.POST, '/api/cron/ont-health', { method: 'POST', headers: h })).status).toBe(200);
    expect((await call(ontHealth.GET, '/api/cron/ont-health', { headers: h })).status).toBe(200);
  });
  it('ignores ?secret= unless explicitly allowed', async () => {
    const url = `/api/cron/invoices?secret=${TEST_CRON_SECRET}`;
    expect((await call(cronInvoices.GET, url)).status).toBe(401);
    process.env.ALLOW_CRON_QUERY_SECRET = 'true';
    expect((await call(cronInvoices.GET, url)).status).toBe(200);
  });
  it('rejects a wrong secret', async () => {
    expect((await call(cronInvoices.POST, '/api/cron/invoices', { method: 'POST', headers: { authorization: 'Bearer nope' } })).status).toBe(401);
  });
});
