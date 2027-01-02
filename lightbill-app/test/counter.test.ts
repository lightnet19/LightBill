/** Loket Kasir: face-to-face payments, their receipt, and the cashier's takings. */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const sent = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ success: true, channelUsed: 'whatsapp' })));
vi.mock('@/lib/notification-service', () => ({ sendNotification: sent, sendDirectNotification: vi.fn() }));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as loket from '@/app/api/loket/route';

const ID = 'cust-loket';
const BILLS = ['bill-loket-aaaa0001', 'bill-loket-aaaa0002'];
let token: string;

const get = (q = '', as = token) => call(loket.GET, `/x?q=${encodeURIComponent(q)}`, { token: as });
const pay = (body: Record<string, unknown>, as = token) =>
  call(loket.POST, '/x', { method: 'POST', token: as, body: { customerId: ID, invoiceIds: BILLS, total: 250000, method: 'tunai', ...body } });
const statuses = async () => (await prisma.invoice.findMany({ where: { id: { in: BILLS } }, orderBy: { id: 'asc' } })).map((i) => i.status);

async function clean() {
  // Other test files record payments as these users too.
  await prisma.invoice.updateMany({ where: { paidById: { in: [FX.staffId('kasir'), FX.staffId('admin')] } }, data: { paidById: null } });
  // Cash in a cashier's hands is history a staff reset must not throw away.
  await prisma.cashEntry.deleteMany({ where: { tenantId: FX.tenantId } });
  await prisma.invoice.deleteMany({ where: { customerId: ID } });
  await prisma.customer.deleteMany({ where: { id: ID } });
}

beforeEach(async () => {
  sent.mockClear();
  await clean();
  await prisma.customer.create({
    data: { id: ID, tenantId: FX.tenantId, packageId: FX.packageId, routerId: FX.routerId, name: 'Siti Loket', phone: '081299900011', address: 'x', status: 'isolir' },
  });
  for (const [i, totalAmount] of [100000, 150000].entries()) {
    await prisma.invoice.create({
      data: { id: BILLS[i], tenantId: FX.tenantId, customerId: ID, period: `2025-0${i + 1}`, amount: totalAmount, totalAmount, status: 'jatuh_tempo', dueDate: new Date(`2025-0${i + 1}-20`) },
    });
  }
  token = await staffToken('kasir');
});
afterAll(clean);

describe('loket', () => {
  it('finds a customer by name or phone, with everything they owe', async () => {
    for (const q of ['siti lok', '+62 812-9990-0011', 'INV-AAAA0002']) {
      const found = (await get(q)).json.customers.find((c: { id: string }) => c.id === ID);
      expect(found, q).toMatchObject({ total: 250000, status: 'isolir' });
      expect(found.bills.map((b: { id: string }) => b.id)).toEqual(BILLS);
    }
  });

  it('takes cash for several bills at once, gives change and sends the receipt', async () => {
    const res = await pay({ received: 300000 });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ change: 50000, received: 300000, sent: 'whatsapp', receipt: { customer: 'Siti Loket', total: 250000, method: 'tunai' } });
    expect(res.json.receipt.bills).toHaveLength(2);
    expect(await statuses()).toEqual(['lunas', 'lunas']);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: ID } })).status).toBe('active');
    expect(sent).toHaveBeenCalledTimes(1);
    const message = (sent.mock.calls[0][1] as { text: string }).text;
    expect(message).toContain('Siti Loket');
    expect(message).toContain('Rp 250.000');

    const { today } = (await get()).json;
    expect(today.totals).toEqual({ tunai: 250000 });
    expect(today.receipts).toMatchObject([{ customer: 'Siti Loket', total: 250000, cashier: 'Staff kasir' }]);
    expect(today.receipts[0].bills).toHaveLength(2);
    // Someone else's takings are their own.
    expect((await get('', await staffToken('admin'))).json.today.receipts).toEqual([]);
  });

  it('counts a transfer apart from the cash to hand over', async () => {
    expect((await pay({ invoiceIds: [BILLS[0]], total: 100000, method: 'transfer' })).status).toBe(200);
    expect((await pay({ invoiceIds: [BILLS[1]], total: 150000 })).status).toBe(200);
    expect((await get()).json.today.totals).toEqual({ tunai: 150000, transfer: 100000 });
  });

  it('records nothing when the money is short or the amount shown is out of date', async () => {
    expect((await pay({ received: 200000 })).status).toBe(400);
    expect((await pay({ total: 100000 })).status).toBe(409);
    expect((await pay({ method: 'emas' })).status).toBe(400);
    expect((await pay({ invoiceIds: [] })).status).toBe(400);
    expect((await pay({ customerId: FX.customerActive })).status).toBe(409);
    expect(await statuses()).toEqual(['jatuh_tempo', 'jatuh_tempo']);
    expect(sent).not.toHaveBeenCalled();
  });

  it('does not take the same bill twice', async () => {
    const [a, b] = await Promise.all([pay({}), pay({})]);
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect((await get()).json.today.totals).toEqual({ tunai: 250000 });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('is for those who may record payments', async () => {
    const teknisi = await staffToken('teknisi');
    expect((await get('', teknisi)).status).toBe(403);
    expect((await pay({}, teknisi)).status).toBe(403);
  });
});
