import { describe, it, expect, afterEach } from 'vitest';
import { getClientIp } from '@/lib/client-ip';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';
import * as login from '@/app/api/auth/login/route';
import * as clientAuth from '@/app/api/client/auth/route';

const req = (headers: Record<string, string>) => new Request('http://test.local/', { headers });

describe('SEC-H01 client IP resolution', () => {
  afterEach(() => {
    delete process.env.TRUSTED_PROXY_HOPS;
    delete process.env.TRUSTED_IP_HEADER;
  });

  it('uses the entry appended by the trusted proxy, ignoring client-supplied entries', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }))).toBe('203.0.113.7');
  });
  it('honours TRUSTED_PROXY_HOPS', () => {
    process.env.TRUSTED_PROXY_HOPS = '2';
    expect(getClientIp(req({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 10.0.0.1' }))).toBe('203.0.113.7');
  });
  it('honours TRUSTED_IP_HEADER', () => {
    process.env.TRUSTED_IP_HEADER = 'cf-connecting-ip';
    expect(getClientIp(req({ 'cf-connecting-ip': '198.51.100.4', 'x-forwarded-for': '6.6.6.6' }))).toBe('198.51.100.4');
  });
  it('returns unknown without proxy information', () => {
    expect(getClientIp(req({}))).toBe('unknown');
  });
});

describe('SEC-H01 staff login limits', () => {
  const attempt = (username: string, password: string, ip: string, extra: Record<string, string> = {}) =>
    call(login.POST, '/api/auth/login', { body: { username, password }, headers: { 'x-forwarded-for': ip, ...extra } });

  it('spoofed x-tenant-id / x-forwarded-for prefixes do not reset the per-IP counter', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await attempt(`ghost${i}`, 'wrong', `10.${i}.0.1, 192.0.2.200`, { 'x-tenant-id': `t${i}` });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('locks an account after 5 failures regardless of source IP', async () => {
    for (let i = 0; i < 5; i++) expect((await attempt('kasir', 'wrong', `192.0.2.${10 + i}`)).status).toBe(401);
    expect((await attempt('kasir', FX.password, '192.0.2.30')).status).toBe(429);
  });

  it('successful logins do not count as failures', async () => {
    for (let i = 0; i < 6; i++) expect((await attempt('noc', FX.password, `192.0.2.${40 + i}`)).status).toBe(200);
  });
});

describe('SEC-C02 customer login limits', () => {
  it('successful logins do not lock the account', async () => {
    for (let i = 0; i < 7; i++) {
      const r = await call(clientAuth.POST, '/api/client/auth', {
        body: { identifier: FX.customerActive, phone: FX.customerPhone },
        headers: { 'x-forwarded-for': `198.18.0.${i}` },
      });
      expect(r.status).toBe(200);
    }
  });
});
