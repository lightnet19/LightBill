/**
 * Email engine and OLT alerts: email reports honestly whether it was sent;
 * OLT alerts go to admins on every change and to technicians only when it is
 * serious, stamped with the ISP's local time.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const sent = vi.hoisted(() => ({ list: [] as { phone: string; text: string }[] }));
vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async () => ({ success: true })),
  sendDirectNotification: vi.fn(async (_t: string, to: { phone: string }, msg: { text: string }) => { sent.list.push({ phone: to.phone, text: msg.text }); }),
}));

import prisma from '@/lib/prisma';
import { sendEmail } from '@/lib/email-engine';
import { sendOltAlert } from '@/lib/olt/alert';
import { FX } from './setup/fixtures';

const resetEmail = () => prisma.tenant.update({ where: { id: FX.tenantId }, data: { emailProvider: 'none', resendApiKey: null, emailFromAddress: null } });

describe('sendEmail (Resend)', () => {
  let calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: { id: 'em_1' } };
  beforeEach(async () => {
    calls = [];
    reply = { status: 200, body: { id: 'em_1' } };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }));
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { emailProvider: 'resend', resendApiKey: 're_test', emailFromAddress: 'tagihan@isp.example' } });
  });
  afterEach(async () => { vi.unstubAllGlobals(); await resetEmail(); });

  const mail = () => sendEmail({ tenantId: FX.tenantId, to: 'pelanggan@example.com', subject: 'Tagihan', html: '<p>Hai</p>' });

  it('sends through Resend with the ISP key and sender', async () => {
    expect(await mail()).toBe(true);
    expect(calls[0]).toMatchObject({ url: 'https://api.resend.com/emails', auth: 'Bearer re_test', body: { from: 'tagihan@isp.example', to: ['pelanggan@example.com'] } });
  });

  it('reports failure when Resend refuses or answers garbage', async () => {
    reply = { status: 422, body: { message: 'invalid from' } };
    expect(await mail()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>502</html>', { status: 502 })));
    expect(await mail()).toBe(false);
  });

  it('does not send when email is off or the key is missing', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { resendApiKey: null } });
    expect(await mail()).toBe(false);
    await resetEmail();
    expect(await mail()).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('sendOltAlert', () => {
  beforeEach(() => { sent.list = []; });
  afterEach(() => vi.useRealTimers());
  const alert = (prev: 'normal' | 'warning' | 'critical' | 'offline', cur: typeof prev) =>
    sendOltAlert(FX.tenantId, 'OLT-1', 'ZTEG123', '1/1/1:5', 'Budi', prev, cur, -29.5, 2.1, ['0811'], ['0822']);

  it('tells admins about every change and technicians only when critical or offline', async () => {
    await alert('normal', 'warning');
    expect(sent.list.map((s) => s.phone)).toEqual(['0811']);
    sent.list = [];
    await alert('warning', 'offline');
    expect(sent.list.map((s) => s.phone).sort()).toEqual(['0811', '0822']);
  });

  it('sends nothing when the level did not change', async () => {
    await alert('critical', 'critical');
    expect(sent.list).toHaveLength(0);
  });

  it('shows the time in the ISP time zone (WIB)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-01-01T18:30:00Z')); // 2 January 01.30 WIB
    await alert('normal', 'critical');
    expect(sent.list[0].text).toMatch(/2\/1\/2031.*01\.30/);
  });
});
