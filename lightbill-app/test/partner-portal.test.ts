/** What the partner portal gets from the server, and what the ISP hears from it. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as { subject: string; text: string }[]);
vi.mock('@/lib/notification-service', async (original) => ({
  ...(await original<typeof import('@/lib/notification-service')>()),
  sendDirectNotification: async (_: string, __: unknown, message: { subject: string; text: string }) => { sent.push(message); },
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import * as dashboard from '@/app/api/reseller/dashboard/route';
import * as deposit from '@/app/api/reseller/deposit/route';
import { call } from './helpers/request';

const T = 'partner-isp';
const clean = () => prisma.tenant.deleteMany({ where: { id: T } });
let token = '';

beforeAll(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T, phone: '081200000001', language: 'en', currency: 'IDR', timezone: 'Asia/Makassar', manualTransferInfo: 'BCA 123 a.n. ISP' } });
  await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 'M', username: `${T}-s`, passwordHash: 'x', role: 'reseller' } });
  await prisma.mitra.create({ data: { tenantId: T, name: 'Kios', phone: '0812', slug: `${T}-m`, staffId: `${T}-s` } });
  token = await signToken({ id: `${T}-s`, username: `${T}-s`, role: 'reseller', tenantId: T, type: 'staff' }, '1h');
});
afterAll(clean);

describe('the partner portal', () => {
  it('learns the language, currency and timezone of its ISP', async () => {
    const home = await call(dashboard.GET, '/api/reseller/dashboard', { token });
    expect(home.json.mitra.tenant).toMatchObject({ language: 'en', currency: 'IDR', timezone: 'Asia/Makassar' });
    const page = await call(deposit.GET, '/api/reseller/deposit', { token });
    expect(page.json.locale).toMatchObject({ language: 'en', currency: 'IDR' });
  });

  it('shows the partner where to transfer', async () => {
    const page = await call(deposit.GET, '/api/reseller/deposit', { token });
    expect(page.json.contact).toEqual({ name: T, phone: '081200000001', manualTransferInfo: 'BCA 123 a.n. ISP' });
  });

  it('reports a transfer to the ISP in the ISP\'s language', async () => {
    const res = await call(deposit.POST, '/api/reseller/deposit', { method: 'POST', token, body: { amount: 50000, senderBank: 'BCA', senderName: 'Siti' } });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('PARTNER DEPOSIT REPORTED');
    expect(sent[0].text).toContain('Amount: *Rp 50,000*');
    expect(sent[0].text).not.toMatch(/Nominal|Pengirim/);
    // Staff approval still reads the stored amount.
    expect(res.json.transaction.description).toMatch(/^\[PENDING\] Konfirmasi Rp 50\.000 via BCA/);
  });
});
