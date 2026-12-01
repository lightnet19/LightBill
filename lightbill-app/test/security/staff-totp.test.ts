import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { hashSync } from 'bcryptjs';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { resetRateLimit } from '@/lib/rate-limit';
import { hotp, currentStep, verifyTotp, base32Encode, generateTotpSecret } from '@/lib/totp';
import { issueStaffToken } from '@/lib/staff-session';
import * as login from '@/app/api/auth/login/route';
import * as loginTotp from '@/app/api/auth/login/totp/route';
import * as totpApi from '@/app/api/auth/totp/route';
import * as refresh from '@/app/api/auth/refresh/route';
import * as staffApi from '@/app/api/staff/route';
import * as customersApi from '@/app/api/customers/route';
import * as exportApi from '@/app/api/backup/export/route';

const PW = 'Password-123!';
let seq = 0;
async function makeStaff(role = 'admin') {
  seq++;
  const s = await prisma.staff.create({
    data: { tenantId: FX.tenantId, name: `T${seq}`, username: `totp-${seq}-${Date.now()}`, role, passwordHash: hashSync(PW, 4) },
    include: { tenant: true },
  });
  return s;
}
const cookieOf = (setCookie: string | null) => (setCookie || '').match(/lnb_token=([^;]+)/)?.[1] || '';
const asCookie = (t: string) => ({ cookie: `lnb_token=${t}`, 'sec-fetch-site': 'same-origin' });

async function enableTotp(staff: { id: string } & Parameters<typeof issueStaffToken>[0]) {
  const token = await issueStaffToken(staff);
  const setup = await call(totpApi.POST, '/api/auth/totp', { token, body: { action: 'setup' } });
  expect(setup.status).toBe(200);
  expect(setup.json.qr).toMatch(/^data:image\/png;base64,/);
  const secret: string = setup.json.secret;
  const en = await call(totpApi.POST, '/api/auth/totp', { token, body: { action: 'enable', code: hotp(secret, currentStep()) } });
  expect(en.status).toBe(200);
  expect(en.json.recoveryCodes).toHaveLength(10);
  return { secret, recoveryCodes: en.json.recoveryCodes as string[], oldToken: token, newToken: cookieOf(en.headers.get('set-cookie')) };
}

beforeEach(async () => { await prisma.tenant.update({ where: { id: FX.tenantId }, data: { requireAdminTotp: false } }); });
afterAll(async () => { await prisma.tenant.update({ where: { id: FX.tenantId }, data: { requireAdminTotp: false } }); });

describe('TOTP primitives', () => {
  it('matches the RFC 6238 SHA1 test vectors (6 digits)', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(hotp(secret, Math.floor(59 / 30))).toBe('287082');
    expect(hotp(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(hotp(secret, Math.floor(1234567890 / 30))).toBe('005924');
    expect(hotp(secret, Math.floor(2000000000 / 30))).toBe('279037');
  });
  it('accepts one step of clock drift and nothing beyond', () => {
    const s = generateTotpSecret();
    const now = Date.now();
    expect(verifyTotp(s, hotp(s, currentStep(now) - 1), now)).not.toBeNull();
    expect(verifyTotp(s, hotp(s, currentStep(now) + 2), now)).toBeNull();
    expect(verifyTotp(s, 'abcdef', now)).toBeNull();
  });
});

describe('staff 2FA', () => {
  it('stores the secret encrypted and revokes older sessions on enable', async () => {
    const s = await makeStaff();
    const { secret, oldToken, newToken } = await enableTotp(s);
    const raw = await prisma.$queryRawUnsafe<Array<{ v: string }>>(`SELECT "totpSecret" AS v FROM "Staff" WHERE "id" = '${s.id}'`);
    expect(raw[0].v).not.toBe(secret);
    expect((await call(customersApi.GET, '/api/customers', { token: oldToken })).status).toBe(401);
    expect((await call(customersApi.GET, '/api/customers', { headers: asCookie(newToken) })).status).toBe(200);
  });

  it('login requires the second factor, rejects replays, and accepts a recovery code once', async () => {
    const s = await makeStaff();
    const { secret, recoveryCodes } = await enableTotp(s);
    await resetRateLimit(`login:user:${s.username}`);
    const first = await call(login.POST, '/api/auth/login', { body: { username: s.username, password: PW }, headers: { 'x-forwarded-for': '198.51.100.120' } });
    expect(first.status).toBe(200);
    expect(first.json.totpRequired).toBe(true);
    expect(first.headers.get('set-cookie')).toBeNull();
    const challenge = first.json.challenge;

    // The challenge is not a session.
    expect((await call(customersApi.GET, '/api/customers', { token: challenge })).status).toBe(401);

    // The code used during enable is already spent; use the next step.
    const code = hotp(secret, currentStep() + 1);
    const ok = await call(loginTotp.POST, '/api/auth/login/totp', { body: { challenge, code } });
    expect(ok.status).toBe(200);
    expect(cookieOf(ok.headers.get('set-cookie'))).not.toBe('');
    const replay = await call(loginTotp.POST, '/api/auth/login/totp', { body: { challenge, code } });
    expect(replay.status).toBe(401);

    const rec = await call(loginTotp.POST, '/api/auth/login/totp', { body: { challenge, code: recoveryCodes[0].toLowerCase() } });
    expect(rec.status).toBe(200);
    expect((await call(loginTotp.POST, '/api/auth/login/totp', { body: { challenge, code: recoveryCodes[0] } })).status).toBe(401);
  });

  it('locks the account after repeated wrong codes', async () => {
    const s = await makeStaff();
    await enableTotp(s);
    await resetRateLimit(`login:user:${s.username}`);
    const { json } = await call(login.POST, '/api/auth/login', { body: { username: s.username, password: PW }, headers: { 'x-forwarded-for': '198.51.100.121' } });
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await call(loginTotp.POST, '/api/auth/login/totp', { body: { challenge: json.challenge, code: '000000' } })).status;
    expect(last).toBe(429);
  });

  it('disabling needs password and code; owner can reset a colleague', async () => {
    const s = await makeStaff('kasir');
    const { secret, newToken } = await enableTotp(s);
    const wrongPw = await call(totpApi.POST, '/api/auth/totp', { headers: asCookie(newToken), body: { action: 'disable', password: 'nope', code: hotp(secret, currentStep() + 1) } });
    expect(wrongPw.status).toBe(401);

    const owner = await staffToken('owner');
    const reset = await call(staffApi.POST, '/api/staff', { token: owner, body: { action: 'reset_totp', id: s.id } });
    expect(reset.status).toBe(200);
    const after = await prisma.staff.findUnique({ where: { id: s.id } });
    expect(after?.totpEnabledAt).toBeNull();
    expect(after?.totpSecret).toBeNull();

    const kasir = await staffToken('kasir');
    expect((await call(staffApi.POST, '/api/staff', { token: kasir, body: { action: 'reset_totp', id: s.id } })).status).toBe(403);
  });

  it('when required, an admin without 2FA can only reach the setup endpoints (even with an old session)', async () => {
    const s = await makeStaff('admin');
    const oldSession = await issueStaffToken(s);
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { requireAdminTotp: true } });

    expect((await call(customersApi.GET, '/api/customers', { token: oldSession })).status).toBe(401);
    const status = await call(totpApi.GET, '/api/auth/totp', { token: oldSession });
    expect(status.status).toBe(200);
    expect(status.json.setupRequired).toBe(true);

    await resetRateLimit(`login:user:${s.username}`);
    const li = await call(login.POST, '/api/auth/login', { body: { username: s.username, password: PW }, headers: { 'x-forwarded-for': '198.51.100.122' } });
    expect(li.json.mfaSetupRequired).toBe(true);
    const restricted = cookieOf(li.headers.get('set-cookie'));
    expect((await call(customersApi.GET, '/api/customers', { headers: asCookie(restricted) })).status).toBe(401);
    // Refreshing does not shed the restriction.
    const ref = await call(refresh.POST, '/api/auth/refresh', { headers: asCookie(restricted) });
    expect(ref.status).toBe(200);
    expect((await call(customersApi.GET, '/api/customers', { headers: asCookie(cookieOf(ref.headers.get('set-cookie'))) })).status).toBe(401);

    // Kasir is not affected by the owner/admin requirement.
    expect((await call(customersApi.GET, '/api/customers', { token: await staffToken('kasir') })).status).toBe(200);

    // Required 2FA cannot be turned off.
    const { secret, newToken } = await enableTotp(s);
    expect((await call(customersApi.GET, '/api/customers', { headers: asCookie(newToken) })).status).toBe(200);
    const off = await call(totpApi.POST, '/api/auth/totp', { headers: asCookie(newToken), body: { action: 'disable', password: PW, code: hotp(secret, currentStep() + 1) } });
    expect(off.status).toBe(403);
  });

  it('never exposes 2FA secrets in the staff list or backups', async () => {
    const s = await makeStaff('teknisi');
    const { secret } = await enableTotp(s);
    const owner = await staffToken('owner');
    const list = await call(staffApi.GET, '/api/staff', { token: owner });
    const row = list.json.staff.find((x: { id: string }) => x.id === s.id);
    expect(row.totpEnabled).toBe(true);
    expect(JSON.stringify(list.json)).not.toMatch(/totpSecret|totpRecovery|passwordHash/);

    const res = await exportApi.POST(new Request('http://test.local/api/backup/export', {
      method: 'POST', headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ modules: ['staff'] }),
    }));
    const AdmZip = (await import('adm-zip')).default;
    const csv = new AdmZip(Buffer.from(await res.arrayBuffer())).readAsText('staff.csv');
    expect(csv.split('\n')[0]).not.toMatch(/totp|passwordHash/i);
    expect(csv).not.toContain(secret);
  });

  it('only the owner can change the 2FA requirement', async () => {
    const tenantApi = await import('@/app/api/tenant/route');
    const admin = await staffToken('admin');
    const r = await call(tenantApi.PUT, '/api/tenant', { method: 'PUT', token: admin, body: { requireAdminTotp: true } });
    expect(r.status).toBe(403);
  });
});
