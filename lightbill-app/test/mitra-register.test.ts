/**
 * Mitra accounts get a strong login password and a sane commission, a
 * deposit always comes with its ledger entry, and the public sign-up form
 * only offers packages a new customer can actually order.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { compareSync } from 'bcryptjs';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as mitraApi from '@/app/api/mitra/route';
import * as registerApi from '@/app/api/public/[tenantSlug]/register/route';

const T = 'tenant-mitra-reg';

async function reset() {
  await prisma.mitraTransaction.deleteMany({ where: { tenantId: T } });
  await prisma.mitra.deleteMany({ where: { tenantId: T } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.customerRegistration.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
}

beforeEach(async () => {
  await reset();
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Mitra', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'Owner', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
});
afterAll(reset);

const mitra = async (body: Record<string, unknown>) =>
  call(mitraApi.POST, '/api/mitra', { token: await signToken({ id: `${T}-owner`, username: 'o', role: 'owner', tenantId: T, type: 'staff' }, '1h'), body });

describe('mitra', () => {
  it('gets a random login password, never the phone number or "reseller123"', async () => {
    const res = await mitra({ name: 'Mitra Satu', phone: '081277776666' });
    expect(res.status).toBe(200);
    expect(res.json.generatedPassword).toMatch(/^[a-z2-9]{12}$/);
    const staff = await prisma.staff.findFirst({ where: { tenantId: T, role: 'reseller' } });
    expect(compareSync('081277776666', staff!.passwordHash)).toBe(false);
    expect(compareSync('reseller123', staff!.passwordHash)).toBe(false);
    expect(compareSync(res.json.generatedPassword, staff!.passwordHash)).toBe(true);
  });

  it('rejects a short password and a commission outside 0–100%', async () => {
    expect((await mitra({ name: 'M', password: '123' })).status).toBe(400);
    expect((await mitra({ name: 'M', commissionRate: 5 })).status).toBe(400);
    expect((await mitra({ name: 'M', commissionRate: -0.1 })).status).toBe(400);
    expect(await prisma.mitra.count({ where: { tenantId: T } })).toBe(0);
    const ok = await mitra({ name: 'M', commissionRate: 0.15 });
    expect(ok.json.mitra.commissionRate).toBe(0.15);
    expect((await mitra({ action: 'edit', id: ok.json.mitra.id, name: 'M', commissionRate: 2 })).status).toBe(400);
  });

  it('turns a custom referral slug into a URL-safe one', async () => {
    const res = await mitra({ name: 'M', slug: '../Toko Budi?x=1' });
    expect(res.json.mitra.slug).toMatch(/^toko-budi-x-1(-\d+)?$/);
  });

  it('records every deposit in the ledger', async () => {
    const m = (await mitra({ name: 'M' })).json.mitra;
    expect((await mitra({ action: 'deposit', id: m.id, amount: 50000 })).status).toBe(200);
    expect((await prisma.mitra.findUnique({ where: { id: m.id } }))!.balance).toBe(50000);
    expect(await prisma.mitraTransaction.count({ where: { mitraId: m.id, type: 'deposit', amount: 50000 } })).toBe(1);
  });
});

describe('public sign-up form', () => {
  beforeEach(async () => {
    await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.70', username: 'a', password: 'b' } });
    await prisma.package.create({ data: { id: `${T}-home`, tenantId: T, name: 'Rumah 20M', price: 150000, speed: '20M', profileName: 'p' } });
    await prisma.package.create({ data: { id: `${T}-old`, tenantId: T, name: 'Lama', price: 100000, speed: '10M', profileName: 'p', isActive: false } });
    await prisma.package.create({ data: { id: `${T}-hs`, tenantId: T, name: 'Voucher 1 Hari', price: 5000, speed: '5M', profileName: 'v', type: 'hotspot' } });
  });

  it('lists only active home packages', async () => {
    const res = await call(registerApi.GET, `/api/public/${T}/register`, { params: { tenantSlug: T } });
    expect(res.json.packages.map((p: { id: string }) => p.id)).toEqual([`${T}-home`]);
  });

  it.each(['old', 'hs'])('refuses a sign-up for the %s package', async (pkg) => {
    const res = await call(registerApi.POST, `/api/public/${T}/register`, {
      params: { tenantSlug: T },
      headers: { 'x-forwarded-for': `203.0.113.${pkg === 'old' ? 11 : 12}` },
      body: { nameKtp: 'Budi Santoso', nickname: 'budi', phone: '081234500001', address: 'Jl. Melati 1', idNumber: '3509011234560001', packageId: `${T}-${pkg}` },
    });
    expect(res.status).toBe(404);
    expect(await prisma.customerRegistration.count({ where: { tenantId: T } })).toBe(0);
  });
});
