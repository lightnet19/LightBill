import { describe, it, expect, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { calculateProrata } from '@/lib/billing';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';
import { TEST_CRON_SECRET } from './setup/constants';
import * as cronInvoices from '@/app/api/cron/invoices/route';

afterEach(() => vi.useRealTimers());

describe('BUG-02 billing timezone', () => {
  it('prorata counts the activation day in local time', () => {
    // 2026-03-15 00:30 WIB = 2026-03-14 17:30 UTC -> 17 of 31 days
    const r = calculateProrata(310000, new Date('2026-03-14T17:30:00Z'), '2026-03', 'Asia/Jakarta');
    expect(r.note).toContain('sisa 17 dari 31 hari');
    expect(r.baseAmount).toBe(170000);
  });

  it('cron bills CYCLE customers on their local activation day with a local due date', async () => {
    const c = await prisma.customer.create({
      data: {
        tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Cycle Customer',
        status: 'active', billingMode: 'CYCLE', paymentType: 'prabayar',
        activatedAt: new Date('2026-01-31T17:30:00Z'), // 1 Feb 00:30 WIB
      },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-02-28T18:00:00Z')); // 1 Mar 01:00 WIB
    const r = await call(cronInvoices.POST, '/api/cron/invoices', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
    vi.useRealTimers();
    expect(r.status).toBe(200);
    const inv = await prisma.invoice.findFirst({ where: { customerId: c.id } });
    expect(inv?.period).toBe('2026-03');
    // Prepaid: due 3 days later at the end of the local day (4 Mar 23:59:59.999 WIB).
    expect(inv?.dueDate.toISOString()).toBe('2026-03-04T16:59:59.999Z');
  });
});
