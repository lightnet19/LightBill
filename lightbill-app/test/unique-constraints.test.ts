/**
 * Migration 0004: one PPPoE username per ISP and one mitra commission per
 * referred customer, plus the upgrade path for databases that already hold
 * duplicates (scripts/check-duplicates.ts).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async () => {}),
  sendDirectNotification: vi.fn(async () => {}),
}));
vi.mock('@/lib/mikrotik', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({ createPPPoESecret: async () => true }),
}));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as customersApi from '@/app/api/customers/route';
import { approveRegistration, RegistrationError } from '@/lib/field-registration-service';
import { unlockReferralRewards } from '@/lib/referral-service';

const APP = path.resolve(__dirname, '..');
const T = 'tenant-unique';

async function reset() {
  await prisma.mitraTransaction.deleteMany({ where: { tenantId: T } });
  await prisma.customerRegistration.deleteMany({ where: { tenantId: T } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.mitra.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Unik', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.20', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'Admin', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
}

const reg = (n: number, pppoeUser: string) => prisma.customerRegistration.create({
  data: {
    tenantId: T, nameKtp: `Reg ${n}`, nickname: `reg${n}`, phone: `08780000000${n}`, address: 'x', idNumber: `350900000000000${n}`,
    packageId: `${T}-p`, routerId: `${T}-r`, pppoeUser, pppoePass: 'x',
  },
});

beforeEach(reset);

describe('unique PPPoE username per ISP', () => {
  it('the customer API answers 409 for a taken username, on create and on update', async () => {
    const admin = await staffToken('admin');
    const base = { routerId: FX.routerId, packageId: FX.packageId, address: 'Jl. Unik', phone: '081299990001' };
    const created: string[] = [];
    try {
      const a = await call(customersApi.POST, '/api/customers', { token: admin, body: { ...base, name: 'Unik A', pppoeUser: 'unik-satu', pppoePass: 'x' } });
      expect(a.status).toBe(201);
      created.push(a.json.id);
      const b = await call(customersApi.POST, '/api/customers', { token: admin, body: { ...base, phone: '081299990002', name: 'Unik B', pppoeUser: 'unik-satu', pppoePass: 'x' } });
      expect(b.status).toBe(409);
      const c = await call(customersApi.POST, '/api/customers', { token: admin, body: { ...base, phone: '081299990003', name: 'Unik C', pppoeUser: 'unik-dua', pppoePass: 'x' } });
      created.push(c.json.id);
      const upd = await call(customersApi.PUT, '/api/customers', { token: admin, method: 'PUT', body: { id: created[1], pppoeUser: 'unik-satu' } });
      expect(upd.status).toBe(409);
    } finally {
      await prisma.customer.deleteMany({ where: { id: { in: created } } });
    }
  });

  it('allows the same username in another ISP and many customers without a username', async () => {
    const mk = (tenantId: string, routerId: string, packageId: string, pppoeUser: string | null, n: number) => prisma.customer.create({
      data: { tenantId, routerId, packageId, name: `C${n}`, phone: `08711111000${n}`, address: 'x', pppoeUser, status: 'active' },
    });
    const ids = [
      await mk(T, `${T}-r`, `${T}-p`, 'sama', 1),
      await mk(FX.tenantId, FX.routerId, FX.packageId, 'sama', 2),
      await mk(T, `${T}-r`, `${T}-p`, null, 3),
      await mk(T, `${T}-r`, `${T}-p`, null, 4),
    ].map((c) => c.id);
    await expect(mk(T, `${T}-r`, `${T}-p`, 'sama', 5)).rejects.toMatchObject({ code: 'P2002' });
    await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  });

  it('two registrations with the same username approved at once create one customer', async () => {
    const r1 = await reg(1, 'rebutan');
    const r2 = await reg(2, 'rebutan');
    const results = await Promise.allSettled([approveRegistration(r1.id, `${T}-admin`, T), approveRegistration(r2.id, `${T}-admin`, T)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(RegistrationError);
    expect(await prisma.customer.count({ where: { tenantId: T, pppoeUser: 'rebutan' } })).toBe(1);
    expect(await prisma.invoice.count({ where: { tenantId: T } })).toBe(1);
  });
});

describe('one mitra commission per referred customer', () => {
  it('two first invoices paid at the same time credit the mitra once', async () => {
    const mitra = await prisma.mitra.create({ data: { tenantId: T, name: 'Mitra', slug: 'mitra-u', commissionRate: 0.1 } });
    const r = await reg(3, 'komisi-user');
    const { customer } = await approveRegistration(r.id, `${T}-admin`, T);
    await prisma.customerRegistration.update({ where: { id: r.id }, data: { referralCode: 'MITRA-U' } });
    const mk = (k: string) => prisma.invoice.create({
      data: { tenantId: T, customerId: customer.id, period: k, periodKey: k, amount: 100000, totalAmount: 100000, status: 'lunas', dueDate: new Date() },
    });
    const [a, b] = [await mk('2030-01'), await mk('2030-02')];
    await Promise.all([unlockReferralRewards(a.id), unlockReferralRewards(b.id), unlockReferralRewards(a.id)]);
    const tx = await prisma.mitraTransaction.findMany({ where: { mitraId: mitra.id } });
    expect(tx.map((t) => [t.type, t.amount, t.refKey])).toEqual([['commission', 10000, `commission:${customer.id}`]]);
    expect((await prisma.mitra.findUnique({ where: { id: mitra.id } }))!.balance).toBe(10000);
  });
});

describe('upgrading a database that already has duplicate usernames', () => {
  it('check-duplicates lists them, the migration refuses, and passes once they are fixed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lnb-dup-'));
    const file = path.join(dir, 'old.db');
    try {
      const db = new Database(file);
      const migDir = path.join(APP, 'prisma', 'migrations');
      for (const m of ['0001_init', '0002_client_login_otp', '0003_staff_totp']) {
        db.exec(fs.readFileSync(path.join(migDir, m, 'migration.sql'), 'utf8'));
      }
      const now = new Date().toISOString();
      db.exec(`INSERT INTO Tenant (id, name, slug, createdAt, updatedAt) VALUES ('t1', 'ISP', 'isp', '${now}', '${now}')`);
      db.exec(`INSERT INTO Router (id, tenantId, name, host, username, password, createdAt, updatedAt) VALUES ('r1', 't1', 'R', 'h', 'u', 'p', '${now}', '${now}')`);
      db.exec(`INSERT INTO Package (id, tenantId, name, price, speed, profileName, createdAt, updatedAt) VALUES ('p1', 't1', 'P', 1, '1M', 'x', '${now}', '${now}')`);
      for (const [id, name] of [['c1', 'Asli'], ['c2', 'Kembar']]) {
        db.exec(`INSERT INTO Customer (id, tenantId, routerId, packageId, name, pppoeUser, createdAt, updatedAt) VALUES ('${id}', 't1', 'r1', 'p1', '${name}', 'ganda', '${now}', '${now}')`);
      }

      let out = '';
      let code = 0;
      try {
        execFileSync('npx', ['tsx', 'scripts/check-duplicates.ts'], { cwd: APP, env: { ...process.env, DATABASE_URL: `file:${file}` }, stdio: 'pipe' });
      } catch (e) {
        const err = e as { status: number; stdout: Buffer };
        code = err.status; out = err.stdout.toString();
      }
      expect(code).toBe(1);
      expect(out).toContain('ganda');
      expect(out).toContain('c1');
      expect(out).toContain('c2');

      const m4 = fs.readFileSync(path.join(migDir, '0004_unique_pppoe_and_commission', 'migration.sql'), 'utf8');
      expect(() => db.exec(m4)).toThrow(/UNIQUE/);
      db.exec(`UPDATE Customer SET pppoeUser = 'ganda2' WHERE id = 'c2'`);
      expect(() => db.exec(m4)).not.toThrow();
      db.close();

      const ok = execFileSync('npx', ['tsx', 'scripts/check-duplicates.ts'], { cwd: APP, env: { ...process.env, DATABASE_URL: `file:${file}` }, stdio: 'pipe' }).toString();
      expect(ok).toContain('Tidak ada username PPPoE ganda');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
