import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { settleInvoices, SettlementError } from '@/lib/payment/settle-invoice';
import { fulfillPayment } from '@/lib/payment/fulfillment';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { getRouterClient } from '@/lib/mikrotik';
import * as invoicesApi from '@/app/api/invoices/route';
import * as verifikasi from '@/app/api/finance/verifikasi/route';

let seq = 0;
async function makeInvoice(opts: { customerId?: string; total?: number; externalId?: string; status?: string; notes?: string } = {}) {
  seq++;
  return prisma.invoice.create({
    data: {
      tenantId: FX.tenantId,
      customerId: opts.customerId ?? FX.customerActive,
      period: `2030-${String(seq).padStart(2, '0')}-${seq}`,
      amount: opts.total ?? 100000,
      totalAmount: opts.total ?? 100000,
      status: opts.status ?? 'terbit',
      dueDate: new Date(Date.now() + 86400000),
      externalId: opts.externalId,
      notes: opts.notes,
    },
  });
}

describe('P2-1 settleInvoices', () => {
  it('settles each invoice exactly once under concurrency', async () => {
    const inv = await makeInvoice();
    const runs = await Promise.all(Array.from({ length: 5 }, () =>
      settleInvoices({ tenantId: FX.tenantId, invoiceIds: [inv.id], source: 'gateway', gateway: 'tripay', method: 'QRIS' })));
    expect(runs.reduce((n, r) => n + r.settledIds.length, 0)).toBe(1);
    const logs = await prisma.activityLog.count({ where: { action: 'invoice_settled', detail: { contains: inv.id } } });
    expect(logs).toBe(1);
  });

  it('refuses settlement when the received amount is lower than owed', async () => {
    const inv = await makeInvoice({ total: 150000 });
    await expect(settleInvoices({ tenantId: FX.tenantId, invoiceIds: [inv.id], source: 'gateway', method: 'VA', receivedAmount: 1000 }))
      .rejects.toBeInstanceOf(SettlementError);
    expect((await prisma.invoice.findUnique({ where: { id: inv.id } }))?.status).toBe('terbit');
  });

  it('reactivates an isolated customer once nothing is left unpaid', async () => {
    const c = await prisma.customer.create({
      data: { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Iso', phone: '081277770001', status: 'isolir', pppoeUser: 'iso-user' },
    });
    // The simulated router loads its secrets once per process; add this customer's like provisioning does.
    const router = (await prisma.router.findUnique({ where: { id: FX.routerId } }))!;
    await getRouterClient(router).createPPPoESecret({ name: 'iso-user', password: 'x', service: 'pppoe', profile: 'default', disabled: true });
    const a = await makeInvoice({ customerId: c.id });
    const b = await makeInvoice({ customerId: c.id, status: 'jatuh_tempo' });
    const first = await settleInvoices({ tenantId: FX.tenantId, invoiceIds: [a.id], source: 'manual', method: 'tunai' });
    expect(first.reactivation[c.id]).toBe('skipped_has_remaining_tunggakan');
    const second = await settleInvoices({ tenantId: FX.tenantId, invoiceIds: [b.id], source: 'manual', method: 'tunai' });
    expect(second.reactivation[c.id]).toBe('success');
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.status).toBe('active');
  });
});

describe('P2-1 fulfillPayment', () => {
  it('settles all invoices of a multi-invoice checkout once', async () => {
    const a = await makeInvoice({ externalId: 'MULTI-1' });
    const b = await makeInvoice({ externalId: 'MULTI-1' });
    const [r1, r2] = await Promise.all([
      fulfillPayment({ externalId: 'MULTI-1', gateway: 'tripay', paymentType: 'QRIS', paymentToken: 'x', receivedAmount: 200000 }),
      fulfillPayment({ externalId: 'MULTI-1', gateway: 'tripay', paymentType: 'QRIS', paymentToken: 'x', receivedAmount: 200000 }),
    ]);
    expect(r1.success && r2.success).toBe(true);
    const paid = await prisma.invoice.count({ where: { id: { in: [a.id, b.id] }, status: 'lunas' } });
    expect(paid).toBe(2);
  });

  it('rejects an underpaid gateway payment', async () => {
    await makeInvoice({ externalId: 'UNDER-1', total: 300000 });
    const r = await fulfillPayment({ externalId: 'UNDER-1', gateway: 'xendit', paymentType: 'VA', paymentToken: 'x', receivedAmount: 1000 });
    expect(r.success).toBe(false);
  });

  it('issues exactly one hotspot voucher for duplicate callbacks', async () => {
    const inv = await makeInvoice({ externalId: 'HOT-1', total: 5000, notes: `HOTSPOT_VOUCHER:${FX.hotspotPackageId}:6281234500009:${FX.routerId}` });
    await Promise.all([1, 2, 3].map(() =>
      fulfillPayment({ externalId: 'HOT-1', gateway: 'tripay', paymentType: 'QRIS', paymentToken: 'x', receivedAmount: 5000 })));
    expect(await prisma.voucherBatch.count({ where: { comment: inv.id } })).toBe(1);
  });

  it('ignores malformed hotspot notes instead of shifting fields', async () => {
    const inv = await makeInvoice({ externalId: 'HOT-2', total: 5000, notes: `HOTSPOT_VOUCHER:${FX.hotspotPackageId}:62812:evil:${FX.routerId}` });
    await fulfillPayment({ externalId: 'HOT-2', gateway: 'tripay', paymentType: 'QRIS', paymentToken: 'x', receivedAmount: 5000 });
    expect(await prisma.voucherBatch.count({ where: { comment: inv.id } })).toBe(0);
  });
});

describe('P2-1 API callers', () => {
  it('invoices PUT settles through the service and rejects a second payment', async () => {
    const admin = await staffToken('admin');
    const inv = await makeInvoice();
    const put = (status: string) => call(invoicesApi.PUT, '/api/invoices', { method: 'PUT', token: admin, body: { id: inv.id, status, method: 'tunai' } });
    expect((await put('lunas')).status).toBe(200);
    expect((await put('lunas')).status).toBe(409);
    expect((await put('terbit')).status).toBe(409);
    expect((await put('whatever')).status).toBe(400);
  });

  it('invoices PUT rejects unknown statuses', async () => {
    const admin = await staffToken('admin');
    const inv = await makeInvoice();
    const r = await call(invoicesApi.PUT, '/api/invoices', { method: 'PUT', token: admin, body: { id: inv.id, status: 'gratis' } });
    expect(r.status).toBe(400);
  });

  it('a transfer proof can only be approved once, even concurrently', async () => {
    const kasir = await staffToken('kasir');
    const inv = await makeInvoice();
    const v = await prisma.manualPaymentVerification.create({
      data: { tenantId: FX.tenantId, customerId: FX.customerActive, invoiceId: inv.id, amount: 100000, imageUrl: '/x.jpg', senderPhone: '081234500001', status: 'pending' },
    });
    const results = await Promise.all([1, 2].map(() =>
      call(verifikasi.POST, '/api/finance/verifikasi', { token: kasir, body: { verificationId: v.id, action: 'approve' } })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await prisma.invoice.findUnique({ where: { id: inv.id } }))?.status).toBe('lunas');
  });
});
