import { describe, it, expect, vi } from 'vitest';
import { assertCliSafe, validateOntRegisterParams, withOltValidation, OltInputError } from '@/lib/olt/validate';
import type { OltClient } from '@/lib/olt/types';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import * as ontApi from '@/app/api/olt/[oltId]/ont/route';
import * as ztpApi from '@/app/api/olt/[oltId]/ztp/route';

const valid = { sn: 'ZTEGC1234567', ponPort: '1/1/1', onuId: 5, onuType: 'ZTE-F660', vlan: 100 };

describe('SEC-M01 OLT command validation', () => {
  it('accepts typical vendor values', () => {
    expect(validateOntRegisterParams(valid)).toMatchObject(valid);
    expect(validateOntRegisterParams({ ...valid, sn: '4857544312345678', ponPort: '0/1/0', onuId: 0 })).toBeTruthy();
  });

  it.each([
    ['sn', 'ZTEG1234\nconfigure terminal'],
    ['ponPort', '1/1/1; reboot'],
    ['onuType', 'F660 \n no onu 1'],
    ['vlan', 5000],
    ['onuId', '1\nreboot'],
    ['hotspotSsid', 'Free WiFi\r\nend'],
    ['pppoePass', 'pass word'],
  ])('rejects malicious %s', (field, value) => {
    expect(() => validateOntRegisterParams({ ...valid, [field]: value } as never)).toThrow(OltInputError);
  });

  it('refuses commands with control characters at session level', () => {
    expect(() => assertCliSafe('show gpon onu state')).not.toThrow();
    expect(() => assertCliSafe('show version\nreload')).toThrow(OltInputError);
  });

  it('validates arguments before they reach the driver', async () => {
    const driver = { deleteOnt: vi.fn(async () => {}), rebootOnt: vi.fn(async () => {}) } as unknown as OltClient;
    const client = withOltValidation(driver);
    await expect(client.deleteOnt('1/1/1\nreload', 1)).rejects.toThrow(OltInputError);
    expect(driver.deleteOnt).not.toHaveBeenCalled();
    await client.rebootOnt('1/1/2', 3);
    expect(driver.rebootOnt).toHaveBeenCalledWith('1/1/2', 3);
  });
});

describe('SEC-M01 OLT API input', () => {
  it('ONT registration rejects injected values with 400', async () => {
    const admin = await staffToken('admin');
    const r = await call(ontApi.POST, '/api/olt/x/ont', {
      token: admin, params: { oltId: 'x' }, body: { ...valid, sn: 'ZTEG1234\nwrite' },
    });
    expect(r.status).toBe(400);
  });
  it('ZTP profile rejects an injected SSID with 400', async () => {
    const admin = await staffToken('admin');
    const r = await call(ztpApi.POST, '/api/olt/x/ztp', {
      token: admin, params: { oltId: 'x' },
      body: { ponPort: '1/1/1', routerId: 'r', packageId: 'p', vlanId: 100, hotspotSsid: 'x\nend' },
    });
    expect([400, 404]).toContain(r.status);
    expect(r.status).not.toBe(200);
  });
});
