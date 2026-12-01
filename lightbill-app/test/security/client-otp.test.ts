import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { resetRateLimit } from '@/lib/rate-limit';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';

const sent: string[] = [];
vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async (_id: string, payload: { text: string }) => {
    sent.push(payload.text);
    return process.env.OTP_TEST_UNDELIVERABLE ? { success: false, channelUsed: 'none' } : { success: true, channelUsed: 'whatsapp' };
  }),
}));

import * as clientAuth from '@/app/api/client/auth/route';

const login = (body: Record<string, unknown>, ip = '198.51.100.90') =>
  call(clientAuth.POST, '/api/client/auth', { body: { identifier: FX.customerPppoe, phone: FX.customerPhone, ...body }, headers: { 'x-forwarded-for': ip } });
const lastCode = () => sent[sent.length - 1].match(/\*(\d{6})\*/)![1];
const reset = () => prisma.clientLoginOtp.deleteMany({ where: { customerId: FX.customerActive } });

beforeAll(async () => {
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { clientLoginOtp: true } });
});
beforeEach(async () => {
  await resetRateLimit(`client-login:id:${FX.customerPppoe.toLowerCase()}`);
});
afterAll(async () => {
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { clientLoginOtp: false } });
  await reset();
});

describe('customer portal OTP', () => {
  it('sends a code instead of a token, then logs in with the code (single use)', async () => {
    await reset();
    const first = await login({});
    expect(first.status).toBe(200);
    expect(first.json.otpRequired).toBe(true);
    expect(first.json.token).toBeUndefined();
    expect(first.json.channel).toBe('whatsapp');
    const code = lastCode();

    const row = await prisma.clientLoginOtp.findFirst({ where: { customerId: FX.customerActive } });
    expect(row?.codeHash).not.toContain(code);

    const ok = await login({ otp: code });
    expect(ok.status).toBe(200);
    expect(typeof ok.json.token).toBe('string');
    expect((await login({ otp: code })).status).toBe(401);
  });

  it('rejects wrong codes and locks the code after 5 attempts', async () => {
    await reset();
    await login({}, '198.51.100.91');
    const good = lastCode();
    const wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect((await login({ otp: wrong }, '198.51.100.91')).json.error).toMatch(/salah/);
    expect((await login({ otp: wrong }, '198.51.100.91')).json.error).toMatch(/Terlalu banyak/);
    // The locked code stays unusable; repeated failures also lock the account.
    expect([401, 429]).toContain((await login({ otp: good }, '198.51.100.91')).status);
  });

  it('expired codes are refused', async () => {
    await reset();
    await login({}, '198.51.100.92');
    await prisma.clientLoginOtp.updateMany({ where: { customerId: FX.customerActive }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await login({ otp: lastCode() }, '198.51.100.92');
    expect(r.status).toBe(401);
    expect(r.json.error).toMatch(/kedaluwarsa/);
  });

  it('throttles resends to one per minute', async () => {
    await reset();
    const before = sent.length;
    await login({}, '198.51.100.93');
    const again = await login({}, '198.51.100.93');
    expect(again.status).toBe(200);
    expect(again.json.retryAfterSec).toBeGreaterThan(0);
    expect(sent.length).toBe(before + 1);
  });

  it('does not send a code when ID and phone do not match', async () => {
    const before = sent.length;
    const r = await login({ phone: '081299999999' }, '198.51.100.94');
    expect(r.status).toBe(401);
    expect(sent.length).toBe(before);
  });

  it('reports when no channel can deliver the code', async () => {
    await reset();
    process.env.OTP_TEST_UNDELIVERABLE = '1';
    try {
      const r = await login({}, '198.51.100.95');
      expect(r.status).toBe(503);
      expect(await prisma.clientLoginOtp.count({ where: { customerId: FX.customerActive } })).toBe(0);
    } finally {
      delete process.env.OTP_TEST_UNDELIVERABLE;
    }
  });
});
