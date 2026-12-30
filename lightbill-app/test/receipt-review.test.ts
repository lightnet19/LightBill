/**
 * Reviewing transfer receipts: the reviewer sees what is really owed, the books
 * record the bill (never an OCR reading), uploads are limited, and a ticket
 * pays its SLA incentive once.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { clientToken, staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { resetRateLimit } from '@/lib/rate-limit';
import * as verifikasi from '@/app/api/finance/verifikasi/route';
import * as upload from '@/app/api/client/payment/verify/route';
import * as ticketAction from '@/app/api/tickets/[id]/action/route';

const C = 'cust-review';
const PHONE = '081255507733';
const techs = ['tech-review-a', 'tech-review-b'];

async function clean() {
  await resetRateLimit(`client-receipt:${C}`);
  await prisma.manualPaymentVerification.deleteMany({ where: { customerId: C } });
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.ticket.deleteMany({ where: { customerId: C } });
  await prisma.incentiveLog.deleteMany({ where: { staffId: { in: techs } } });
  await prisma.payrollProfile.deleteMany({ where: { staffId: { in: techs } } });
  await prisma.staff.deleteMany({ where: { id: { in: techs } } });
  await prisma.customer.deleteMany({ where: { id: C } });
}

beforeEach(async () => {
  await clean();
  await prisma.customer.create({ data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Rina Bukti', phone: PHONE, address: 'x', status: 'active' } });
});
afterAll(clean);

const bill = (period: string, group: string | null = null) =>
  prisma.invoice.create({ data: { id: `review-${period}`, tenantId: FX.tenantId, customerId: C, period, amount: 100000, totalAmount: 113000, status: 'terbit', dueDate: new Date(`${period}-10T16:59:59Z`), bulkTransactionId: group } });
const receipt = (amount: number | null, invoiceId: string, ids?: string[]) =>
  prisma.manualPaymentVerification.create({ data: { tenantId: FX.tenantId, customerId: C, invoiceId, invoiceIds: ids ? JSON.stringify(ids) : null, imageUrl: '/x.jpg', senderPhone: PHONE, amount, status: 'pending' } });
const queue = async () => (await call(verifikasi.GET, '/api/finance/verifikasi', { token: await staffToken('kasir') })).json.verifications;

describe('receipt review', () => {
  it('shows the bill total with tax and fees, for every month the transfer pays', async () => {
    const one = await bill('2032-03');
    const v = await receipt(100000, one.id);
    expect((await queue()).find((q: { id: string }) => q.id === v.id).billTotal).toBe(113000);
    const two = await bill('2032-04');
    await prisma.manualPaymentVerification.update({ where: { id: v.id }, data: { invoiceIds: JSON.stringify([one.id, two.id]) } });
    expect((await queue()).find((q: { id: string }) => q.id === v.id).billTotal).toBe(226000);
  });

  it('says who reviewed a receipt', async () => {
    const i = await bill('2032-03');
    const v = await receipt(113000, i.id);
    await call(verifikasi.POST, '/api/finance/verifikasi', { token: await staffToken('kasir'), body: { verificationId: v.id, action: 'approve' } });
    expect((await queue()).find((q: { id: string }) => q.id === v.id).verifiedBy).toEqual({ name: 'Staff kasir', role: 'kasir' });
  });

  it('books the bill total, not the figure the OCR read', async () => {
    const i = await bill('2032-03');
    const v = await receipt(2500, i.id); // e.g. the bank's transfer fee
    const res = await call(verifikasi.POST, '/api/finance/verifikasi', { token: await staffToken('kasir'), body: { verificationId: v.id, action: 'approve' } });
    expect(res.status).toBe(200);
    expect(await prisma.invoice.findUnique({ where: { id: i.id } })).toMatchObject({ status: 'lunas', paidAmount: 113000 });
  });

  it('limits how many receipts one customer can upload', async () => {
    const token = await clientToken(C);
    let last = 0;
    for (let n = 0; n < 11; n++) {
      last = (await call(upload.POST, '/api/client/payment/verify', { token, form: new FormData() })).status;
      if (n < 10) expect(last).toBe(400);
    }
    expect(last).toBe(429);
  });
});

it('a reopened ticket resolved by someone else is not paid a second incentive', async () => {
  for (const id of techs) {
    await prisma.staff.create({ data: { id, tenantId: FX.tenantId, name: id, username: id, passwordHash: 'x', role: 'teknisi' } });
    await prisma.payrollProfile.create({ data: { staffId: id, tenantId: FX.tenantId, ticketIncentive: 10000 } });
  }
  const t = await prisma.ticket.create({ data: { tenantId: FX.tenantId, customerId: C, subject: 'Lambat', category: 'GANGGUAN' } });
  const act = async (body: Record<string, unknown>) =>
    expect((await call(ticketAction.POST, `/api/tickets/${t.id}/action`, { token: await staffToken('admin'), params: { id: t.id }, body })).status).toBe(200);
  await act({ action: 'ASSIGN', staffId: techs[0] });
  await act({ action: 'RESOLVE' });
  await act({ action: 'ASSIGN', staffId: techs[1] });
  await act({ action: 'RESOLVE' });
  expect(await prisma.incentiveLog.findMany({ where: { referenceId: t.id }, select: { staffId: true } })).toEqual([{ staffId: techs[0] }]);
});
