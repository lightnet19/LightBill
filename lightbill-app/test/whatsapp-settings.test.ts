/**
 * WhatsApp gateway settings are stored per ISP (Tenant.wa*, migration 0005)
 * and survive a restart; the cloud API key is encrypted at rest.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { isEncrypted } from '@/lib/crypto';
import { getWaEngine, loadWhatsAppSettings } from '@/lib/whatsapp-engine';
import * as waApi from '@/app/api/whatsapp/route';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
const waEngine = getWaEngine(FX.tenantId);

afterAll(async () => {
  await prisma.tenant.update({
    where: { id: FX.tenantId },
    data: { waGatewayMode: 'local', waApiUrl: null, waApiKey: null, waPhoneNumber: null, waBotEnabled: true, waBlastConfig: null },
  });
  Object.assign(waEngine, { gatewayMode: 'local', apiKey: '', settingsLoaded: false });
});

// Each test starts from the same saved cloud settings, so the order they run in does not matter.
const SAVED = {
  settings: { gatewayMode: 'cloud', apiUrl: 'https://api.fonnte.com', apiKey: 'token-rahasia-123', phoneNumber: '628120000000', botEnabled: false },
  blastConfig: { minDelayMs: 10000, maxDelayMs: 30000, batchSize: 4, batchCooldownMs: 180000, dailyLimit: 150 },
};

const save = async (body: Record<string, unknown>) =>
  call(waApi.POST, '/api/whatsapp', { token: await staffToken('admin'), body: { action: 'save_settings', ...body } });

describe('WhatsApp settings', () => {
  beforeEach(async () => { expect((await save(SAVED)).status).toBe(200); });

  it('are saved to the database, with the API key encrypted', async () => {
    const t = await prisma.tenant.findUnique({ where: { id: FX.tenantId } });
    expect(t).toMatchObject({ waGatewayMode: 'cloud', waApiKey: 'token-rahasia-123', waPhoneNumber: '628120000000', waBotEnabled: false });
    expect(JSON.parse(t!.waBlastConfig!)).toMatchObject({ dailyLimit: 150, batchSize: 4 });

    const raw = await prisma.$queryRawUnsafe<{ waApiKey: string }[]>('SELECT "waApiKey" FROM "Tenant" WHERE id = ?', FX.tenantId);
    expect(raw[0].waApiKey).not.toContain('token-rahasia-123');
    expect(isEncrypted(raw[0].waApiKey)).toBe(true);
  });

  it('are loaded again after a restart', async () => {
    // Simulate a fresh process: the in-memory engine starts from defaults.
    Object.assign(waEngine, { gatewayMode: 'local', apiKey: '', apiUrl: '', phoneNumber: '', botEnabled: true, settingsLoaded: false });
    waEngine.defaultBlastConfig.dailyLimit = 200;
    await loadWhatsAppSettings(FX.tenantId);
    expect(waEngine).toMatchObject({ gatewayMode: 'cloud', apiKey: 'token-rahasia-123', phoneNumber: '628120000000', botEnabled: false, settingsLoaded: true });
    expect(waEngine.defaultBlastConfig.dailyLimit).toBe(150);
  });

  it('keep the existing key when only other fields change', async () => {
    expect((await save({ settings: { botEnabled: true } })).status).toBe(200);
    expect((await prisma.tenant.findUnique({ where: { id: FX.tenantId } }))!.waApiKey).toBe('token-rahasia-123');
  });

  it('reject an unknown gateway mode and risky anti-ban values', async () => {
    expect((await save({ settings: { gatewayMode: 'bogus' } })).status).toBe(400);
    expect((await save({ blastConfig: { minDelayMs: 0 } })).status).toBe(400);
    expect((await prisma.tenant.findUnique({ where: { id: FX.tenantId } }))!.waGatewayMode).toBe('cloud');
  });

  it('show the API key only to messaging managers', async () => {
    const admin = await call(waApi.GET, '/api/whatsapp', { token: await staffToken('admin') });
    expect(admin.json.settings.apiKey).toBe('token-rahasia-123');
    const kasir = await call(waApi.GET, '/api/whatsapp', { token: await staffToken('kasir') });
    if (kasir.status === 200) expect(kasir.json.settings.apiKey).toBeUndefined();
  });
});
