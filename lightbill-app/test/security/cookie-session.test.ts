import { describe, it, expect, beforeAll } from 'vitest';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { isSameOriginRequest } from '@/lib/csrf';
import * as customersApi from '@/app/api/customers/route';
import * as login from '@/app/api/auth/login/route';
import * as refresh from '@/app/api/auth/refresh/route';

let admin: string;
beforeAll(async () => { admin = await staffToken('admin'); });

const cookie = (token: string) => ({ cookie: `theme=dark; lnb_token=${token}` });

describe('P5-4 cookie sessions', () => {
  it('authenticates safe requests from the HttpOnly cookie alone', async () => {
    const r = await call(customersApi.GET, '/api/customers', { headers: cookie(admin) });
    expect(r.status).toBe(200);
  });

  it('accepts state-changing cookie requests from our own origin', async () => {
    const viaFetchMetadata = await call(customersApi.POST, '/api/customers', {
      body: {}, headers: { ...cookie(admin), 'sec-fetch-site': 'same-origin' },
    });
    expect(viaFetchMetadata.status).not.toBe(401);
    const viaOrigin = await call(customersApi.POST, '/api/customers', {
      body: {}, headers: { ...cookie(admin), origin: 'http://test.local' },
    });
    expect(viaOrigin.status).not.toBe(401);
  });

  it('rejects cross-site or unattributed state-changing cookie requests (CSRF)', async () => {
    for (const extra of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { referer: 'https://evil.example/page' },
      {},
    ] as Record<string, string>[]) {
      const r = await call(customersApi.POST, '/api/customers', { body: {}, headers: { ...cookie(admin), ...extra } });
      expect(r.status, JSON.stringify(extra)).toBe(401);
    }
  });

  it('Bearer clients are not subject to the origin check', async () => {
    const r = await call(customersApi.POST, '/api/customers', { body: {}, token: admin, headers: { origin: 'https://elsewhere.example' } });
    expect(r.status).not.toBe(401);
  });

  it('an invalid Bearer header does not shadow a valid cookie', async () => {
    const r = await call(customersApi.GET, '/api/customers', { headers: { ...cookie(admin), authorization: 'Bearer null' } });
    expect(r.status).toBe(200);
  });

  it('honours X-Forwarded-Host behind a reverse proxy', () => {
    const req = new Request('http://127.0.0.1:3000/api/x', {
      method: 'POST', headers: { origin: 'https://billing.isp.example', 'x-forwarded-host': 'billing.isp.example' },
    });
    expect(isSameOriginRequest(req)).toBe(true);
  });
});

describe('P5-4 login and refresh never hand the token to page scripts', () => {
  it('login sets the HttpOnly cookie and omits the token from the body', async () => {
    const r = await call(login.POST, '/api/auth/login', { body: { username: 'admin', password: FX.password }, headers: { 'x-forwarded-for': '198.51.100.40' } });
    expect(r.status).toBe(200);
    expect(r.json.token).toBeUndefined();
    expect(r.json.user.username).toBe('admin');
    const setCookie = r.headers.get('set-cookie') || '';
    expect(setCookie).toMatch(/lnb_token=[^;]+/);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
  });

  it('API clients can still request a Bearer token explicitly', async () => {
    const r = await call(login.POST, '/api/auth/login', {
      body: { username: 'admin', password: FX.password, issueToken: true }, headers: { 'x-forwarded-for': '198.51.100.41' },
    });
    expect(typeof r.json.token).toBe('string');
  });

  it('refresh works from the cookie (same origin) without echoing the token', async () => {
    const ok = await call(refresh.POST, '/api/auth/refresh', { method: 'POST', headers: { ...cookie(admin), 'sec-fetch-site': 'same-origin' } });
    expect(ok.status).toBe(200);
    expect(ok.json.token).toBeUndefined();
    expect(ok.headers.get('set-cookie')).toMatch(/lnb_token=/);
    const csrf = await call(refresh.POST, '/api/auth/refresh', { method: 'POST', headers: { ...cookie(admin), 'sec-fetch-site': 'cross-site' } });
    expect(csrf.status).toBe(401);
  });
});
