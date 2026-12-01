import { describe, it, expect, vi } from 'vitest';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as mikrotik from '@/lib/mikrotik';
import * as hotspotApi from '@/app/api/hotspot/route';

describe('hotspot voucher data quota', () => {
  it('parses quotas in binary units and rejects nonsense', () => {
    expect(mikrotik.parseDataQuota('')).toBeUndefined();
    expect(mikrotik.parseDataQuota('500MB')).toBe(500 * 1024 ** 2);
    expect(mikrotik.parseDataQuota('2 gb')).toBe(2 * 1024 ** 3);
    expect(mikrotik.parseDataQuota('1,5G')).toBe(Math.round(1.5 * 1024 ** 3));
    expect(mikrotik.parseDataQuota('750000')).toBe(750000);
    expect(mikrotik.parseDataQuota('banyak')).toBeNull();
    expect(mikrotik.parseDataQuota('0MB')).toBeNull();
  });

  it('passes the quota to the router (it used to be dropped)', async () => {
    const created: mikrotik.HotspotUserInput[] = [];
    const spy = vi.spyOn(mikrotik, 'getRouterClient').mockReturnValue({
      createHotspotUser: async (u: mikrotik.HotspotUserInput) => { created.push(u); return true; },
    } as unknown as ReturnType<typeof mikrotik.getRouterClient>);
    try {
      const r = await call(hotspotApi.POST, '/api/hotspot', {
        token: await staffToken('admin'),
        body: { routerId: FX.routerId, name: 'Kuota', profileName: 'hs-1d', price: 5000, qty: 2, dataLimit: '2GB', timeLimit: '1d' },
      });
      expect(r.status).toBeLessThan(300);
      expect(created).toHaveLength(2);
      expect(created[0].limitBytesTotal).toBe(2 * 1024 ** 3);
      expect(created[0].limitUptime).toBe('1d');
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects an invalid quota instead of creating unlimited vouchers', async () => {
    const r = await call(hotspotApi.POST, '/api/hotspot', {
      token: await staffToken('admin'),
      body: { routerId: FX.routerId, name: 'Kuota', profileName: 'hs-1d', price: 5000, qty: 1, dataLimit: 'banyak' },
    });
    expect(r.status).toBe(400);
  });
});
