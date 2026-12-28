/**
 * One WhatsApp gateway serves the whole server: only the ISP that owns it may
 * see its secrets or control it. Notification emails carry text, not markup.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

vi.mock('@/lib/whatsapp-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp-engine')>();
  return {
    ...actual,
    runBlastJob: vi.fn(async () => {}),
    startWhatsAppEngine: vi.fn(async () => {}),
    stopWhatsAppEngine: vi.fn(async () => {}),
    disconnectWhatsAppEngine: vi.fn(async () => {}),
  };
});
vi.mock('@/lib/email-engine', () => ({ sendEmail: vi.fn(async () => true) }));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { createBlastJob, gatewayOwnerTenantId, stopWhatsAppEngine, waEngine } from '@/lib/whatsapp-engine';
import { sendDirectNotification } from '@/lib/notification-service';
import { sendEmail } from '@/lib/email-engine';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as waApi from '@/app/api/whatsapp/route';

const OTHER = 'tenant-gw-other';
const otherToken = () => signToken({ id: `${OTHER}-owner`, tenantId: OTHER, role: 'owner', type: 'staff', ver: 0 });
const post = (token: string, body: Record<string, unknown>) => call(waApi.POST, '/api/whatsapp', { token, body });
type View = { settings: { apiKey?: string; localQrCode: string | null; phoneNumber: string; gatewayShared: boolean }; localLogs: string[]; blastJob: unknown };
const view = async (token: string) => (await call(waApi.GET, '/api/whatsapp', { method: 'GET', token })).json as unknown as View;

beforeEach(async () => {
  vi.clearAllMocks();
  await prisma.tenant.upsert({ where: { id: OTHER }, update: {}, create: { id: OTHER, name: 'ISP Kedua', slug: OTHER } });
  await prisma.staff.upsert({
    where: { id: `${OTHER}-owner` }, update: {},
    create: { id: `${OTHER}-owner`, tenantId: OTHER, name: 'Pemilik Kedua', username: `${OTHER}-owner`, passwordHash: 'x', role: 'owner' },
  });
  Object.assign(waEngine, { settingsLoaded: true, apiKey: 'rahasia-isp-pertama', qrCode: 'qr-isp-pertama', phoneNumber: '628111', blastJob: null });
  waEngine.logs = ['log pelanggan ISP pertama'];
});

afterAll(async () => {
  Object.assign(waEngine, { settingsLoaded: false, apiKey: '', qrCode: null, phoneNumber: '', blastJob: null, logs: [] });
  await prisma.staff.deleteMany({ where: { tenantId: OTHER } });
  await prisma.activityLog.deleteMany({ where: { tenantId: OTHER } });
  await prisma.tenant.deleteMany({ where: { id: OTHER } });
});

describe('gateway WhatsApp bersama', () => {
  it('belongs to the first ISP unless another is named', async () => {
    expect(await gatewayOwnerTenantId()).toBe(FX.tenantId);
    vi.stubEnv('WHATSAPP_GATEWAY_TENANT', OTHER);
    expect(await gatewayOwnerTenantId()).toBe(OTHER);
    vi.stubEnv('WHATSAPP_GATEWAY_TENANT', 'salah-ketik');
    expect(await gatewayOwnerTenantId()).toBeNull();
    vi.unstubAllEnvs();
  });

  it('hides the key, QR code, number and logs from another ISP', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: [{ phone: '628999', message: 'x', customerName: 'Rahasia' }] });
    const seen = await view(await otherToken());
    expect(seen.settings.gatewayShared).toBe(true);
    expect(seen.settings.apiKey).toBeUndefined();
    expect(seen.settings.localQrCode).toBeNull();
    expect(seen.settings.phoneNumber).toBe('');
    expect(seen.localLogs).toEqual([]);
    expect(seen.blastJob).toBeNull();

    const mine = await view(await staffToken('owner'));
    expect(mine.settings.apiKey).toBe('rahasia-isp-pertama');
    expect(mine.localLogs.length).toBeGreaterThan(0);
  });

  it.each(['save_settings', 'start_local', 'disconnect_local', 'stop_local', 'local_clear_logs', 'blast_pause', 'blast_resume', 'blast_clear'])(
    'refuses %s from another ISP', async (action) => {
      const job = createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: [{ phone: '628999', message: 'x' }] });
      const res = await post(await otherToken(), { action, settings: { gatewayMode: 'cloud', apiKey: 'milik-penyusup' } });
      expect(res.status).toBe(403);
      expect(waEngine.apiKey).toBe('rahasia-isp-pertama');
      expect(waEngine.blastJob).toBe(job);
      expect(job.status).toBe('queued');
      expect(stopWhatsAppEngine).not.toHaveBeenCalled();
    });

  it('lets another ISP clear its own blast', async () => {
    createBlastJob({ tenantId: OTHER, cohort: 'all', queue: [{ phone: '628999', message: 'x' }] });
    expect((await post(await otherToken(), { action: 'blast_clear' })).status).toBe(200);
    expect(waEngine.blastJob).toBeNull();
  });
});

describe('notification email', () => {
  it('shows typed markup as text', async () => {
    await prisma.tenant.update({ where: { id: OTHER }, data: { emailProvider: 'resend' } });
    await sendDirectNotification(OTHER, { email: 'staf@example.com' }, { subject: 's', text: 'Nama: <a href="x">klik</a>\nbaris' });
    expect(vi.mocked(sendEmail).mock.calls[0][0].html).toBe('Nama: &lt;a href="x"&gt;klik&lt;/a&gt;<br/>baris');
  });
});
