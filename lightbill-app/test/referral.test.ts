/**
 * Referral rewards and discounts: they change what customers are billed,
 * so every rupiah of credit must be used once and never lost.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async () => {}),
  sendDirectNotification: vi.fn(async () => {}),
}));

import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import * as invoicesApi from '@/app/api/invoices/route';
import { FX } from './setup/fixtures';
import {
  processReferral, unlockReferralRewards, applyAccumulatedReferralDiscounts, generateReferralCode,
} from '@/lib/referral-service';

const T = 'tenant-referral';
const OTHER = 'tenant-referral-other';
let seq = 0;

async function resetTenant(id: string, settings: Record<string, unknown> = {}) {
  await prisma.mitraTransaction.deleteMany({ where: { tenantId: id } });
  await prisma.referralReward.deleteMany({ where: { tenantId: id } });
  await prisma.customerRegistration.deleteMany({ where: { tenantId: id } });
  await prisma.invoice.deleteMany({ where: { tenantId: id } });
  await prisma.customer.updateMany({ where: { tenantId: id }, data: { referredById: null } });
  await prisma.customer.deleteMany({ where: { tenantId: id } });
  await prisma.mitra.deleteMany({ where: { tenantId: id } });
  await prisma.package.deleteMany({ where: { tenantId: id } });
  await prisma.router.deleteMany({ where: { tenantId: id } });
  await prisma.tenant.upsert({
    where: { id },
    update: settings,
    create: { id, name: `ISP ${id}`, slug: id, ...settings },
  });
  await prisma.router.create({ data: { id: `${id}-router`, tenantId: id, name: 'R', host: '192.0.2.9', username: 'a', password: 'b', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: `${id}-pkg`, tenantId: id, name: 'Paket', price: 200000, speed: '20M', profileName: 'p' } });
}

async function customer(tenantId: string, name: string, referralCode?: string) {
  seq++;
  return prisma.customer.create({
    data: {
      tenantId, name,
      routerId: tenantId === FX.tenantId ? FX.routerId : `${tenantId}-router`,
      packageId: tenantId === FX.tenantId ? FX.packageId : `${tenantId}-pkg`, phone: `08990000${String(seq).padStart(4, '0')}`,
      address: 'Jl. Tes', pppoeUser: `ref-${tenantId}-${seq}`, pppoePass: 'x', status: 'active', referralCode,
    },
  });
}

async function invoice(tenantId: string, customerId: string, amount: number, status = 'terbit') {
  seq++;
  return prisma.invoice.create({
    data: { tenantId, customerId, period: `2026-${String(seq % 12 + 1).padStart(2, '0')}-${seq}`, periodKey: `k-${seq}`, amount, totalAmount: amount, status, dueDate: new Date() },
  });
}

const reward = (beneficiaryId: string, referrerId: string, refereeId: string, amount: number, status = 'REWARDED') =>
  prisma.referralReward.create({ data: { tenantId: T, referrerId, refereeId, beneficiaryId, amount, status } });

const rewardsOf = (beneficiaryId: string) =>
  prisma.referralReward.findMany({ where: { beneficiaryId }, orderBy: { createdAt: 'asc' } });

beforeEach(async () => {
  await resetTenant(T, {
    referralEnabled: true, referralRewardType: 'fixed', referralRewardValue: 25000,
    referralRefereeRewardEnabled: true, referralRefereeRewardType: 'percentage', referralRefereeRewardValue: 10,
  });
  await resetTenant(OTHER, { referralEnabled: true, referralRewardType: 'fixed', referralRewardValue: 25000 });
});

describe('processReferral', () => {
  it('links the referee and creates a pending reward for the referrer and a usable one for the referee', async () => {
    const andi = await customer(T, 'Andi', 'LNB-ANDI-AB12');
    const budi = await customer(T, 'Budi');
    const result = await prisma.$transaction((tx) => processReferral(tx, budi.id, ' lnb-andi-ab12 '));
    expect(result).toEqual({ refereeDiscountAmount: 20000 }); // 10% of 200,000
    expect((await prisma.customer.findUnique({ where: { id: budi.id } }))!.referredById).toBe(andi.id);
    expect((await rewardsOf(andi.id)).map((r) => [r.status, r.amount])).toEqual([['PENDING', 25000]]);
    expect((await rewardsOf(budi.id)).map((r) => [r.status, r.amount])).toEqual([['REWARDED', 20000]]);
  });

  it('ignores unknown codes, self-referral and codes from another ISP', async () => {
    const andi = await customer(T, 'Andi', 'LNB-ANDI-AB12');
    await customer(OTHER, 'Lain', 'LNB-LAIN-ZZ99');
    const budi = await customer(T, 'Budi');
    expect(await prisma.$transaction((tx) => processReferral(tx, budi.id, 'LNB-NOPE-0000'))).toBeNull();
    expect(await prisma.$transaction((tx) => processReferral(tx, andi.id, 'LNB-ANDI-AB12'))).toBeNull();
    expect(await prisma.$transaction((tx) => processReferral(tx, budi.id, 'LNB-LAIN-ZZ99'))).toBeNull();
    expect(await prisma.referralReward.count({ where: { tenantId: T } })).toBe(0);
  });

  it('does not create rewards twice for the same referee', async () => {
    await customer(T, 'Andi', 'LNB-ANDI-AB12');
    const budi = await customer(T, 'Budi');
    await prisma.$transaction((tx) => processReferral(tx, budi.id, 'LNB-ANDI-AB12'));
    const again = await prisma.$transaction((tx) => processReferral(tx, budi.id, 'LNB-ANDI-AB12'));
    expect(again).toBeNull();
    expect(await prisma.referralReward.count({ where: { tenantId: T, refereeId: budi.id } })).toBe(2);
  });
});

describe('unlockReferralRewards', () => {
  it('unlocks the referrer reward only once the referee has paid', async () => {
    const andi = await customer(T, 'Andi', 'LNB-ANDI-AB12');
    const budi = await customer(T, 'Budi');
    await prisma.$transaction((tx) => processReferral(tx, budi.id, 'LNB-ANDI-AB12'));
    const unpaid = await invoice(T, budi.id, 180000);
    await unlockReferralRewards(unpaid.id);
    expect((await rewardsOf(andi.id))[0].status).toBe('PENDING');
    await prisma.invoice.update({ where: { id: unpaid.id }, data: { status: 'lunas' } });
    await unlockReferralRewards(unpaid.id);
    expect((await rewardsOf(andi.id))[0].status).toBe('REWARDED');
  });

  it('pays a mitra commission once per referred customer', async () => {
    const mitra = await prisma.mitra.create({ data: { tenantId: T, name: 'Mitra A', slug: 'mitra-a', commissionRate: 0.1, phone: '0811' } });
    const budi = await customer(T, 'Budi');
    await prisma.customerRegistration.create({
      data: {
        tenantId: T, customerId: budi.id, status: 'approved', referralCode: 'MITRA-A', nameKtp: 'Budi', nickname: 'budi', phone: '0812',
        address: 'x', idNumber: '3509000000000001', packageId: `${T}-pkg`, routerId: `${T}-router`, pppoeUser: 'budi-reg', pppoePass: 'x',
      },
    });
    const install = await invoice(T, budi.id, 500000, 'lunas');
    await prisma.invoice.update({ where: { id: install.id }, data: { prorataNote: 'Tagihan tambahan' } });
    await unlockReferralRewards(install.id);
    expect((await prisma.mitra.findUnique({ where: { id: mitra.id } }))!.balance).toBe(0); // not on a one-off bill
    const first = await invoice(T, budi.id, 200000, 'lunas');
    const second = await invoice(T, budi.id, 200000, 'lunas');
    await unlockReferralRewards(first.id);
    await unlockReferralRewards(first.id);
    await unlockReferralRewards(second.id);
    expect((await prisma.mitra.findUnique({ where: { id: mitra.id } }))!.balance).toBe(20000);
    expect(await prisma.mitraTransaction.count({ where: { mitraId: mitra.id, type: 'commission' } })).toBe(1);
  });
});

describe('applyAccumulatedReferralDiscounts', () => {
  const apply = (customerId: string, invoiceId: string, bill: number, tenantId = T) =>
    prisma.$transaction((tx) => applyAccumulatedReferralDiscounts(tx, customerId, tenantId, invoiceId, bill));

  it('uses all credit that fits in the bill', async () => {
    const andi = await customer(T, 'Andi');
    const budi = await customer(T, 'Budi');
    await reward(andi.id, andi.id, budi.id, 25000);
    await reward(andi.id, andi.id, budi.id, 30000);
    const inv = await invoice(T, andi.id, 200000);
    expect(await apply(andi.id, inv.id, 200000)).toEqual({ discountAmount: 55000, finalAmount: 145000 });
    expect((await rewardsOf(andi.id)).every((r) => r.status === 'REDEEMED' && r.invoiceId === inv.id)).toBe(true);
  });

  it('keeps unused credit for the next bill when the credit exceeds the bill', async () => {
    const andi = await customer(T, 'Andi');
    const budi = await customer(T, 'Budi');
    await reward(andi.id, andi.id, budi.id, 80000);
    await reward(andi.id, andi.id, budi.id, 50000);
    const inv = await invoice(T, andi.id, 100000);
    expect(await apply(andi.id, inv.id, 100000)).toEqual({ discountAmount: 100000, finalAmount: 0 });

    const rows = await rewardsOf(andi.id);
    const redeemed = rows.filter((r) => r.status === 'REDEEMED').reduce((s, r) => s + r.amount, 0);
    const left = rows.filter((r) => r.status === 'REWARDED').reduce((s, r) => s + r.amount, 0);
    expect(redeemed).toBe(100000);
    expect(left).toBe(30000);

    const next = await invoice(T, andi.id, 100000);
    expect(await apply(andi.id, next.id, 100000)).toEqual({ discountAmount: 30000, finalAmount: 70000 });
  });

  it('never applies the same credit twice and ignores pending or foreign rewards', async () => {
    const andi = await customer(T, 'Andi');
    const budi = await customer(T, 'Budi');
    await reward(andi.id, andi.id, budi.id, 40000);
    await reward(andi.id, andi.id, budi.id, 25000, 'PENDING');
    const inv = await invoice(T, andi.id, 200000);
    expect((await apply(andi.id, inv.id, 200000)).discountAmount).toBe(40000);
    expect((await apply(andi.id, inv.id, 200000)).discountAmount).toBe(0);
    expect((await apply(andi.id, inv.id, 200000, OTHER)).discountAmount).toBe(0);
  });
});

describe('deleting an invoice', () => {
  it('returns referral credit used on an unpaid invoice, but not on a paid one', async () => {
    const andi = await customer(FX.tenantId, 'Andi Ref');
    const mk = (amount: number) => prisma.referralReward.create({
      data: { tenantId: FX.tenantId, referrerId: andi.id, refereeId: andi.id, beneficiaryId: andi.id, amount, status: 'REWARDED' },
    });
    try {
      await mk(30000);
      const unpaid = await invoice(FX.tenantId, andi.id, 100000);
      await prisma.$transaction((tx) => applyAccumulatedReferralDiscounts(tx, andi.id, FX.tenantId, unpaid.id, 100000));
      const admin = await staffToken('admin');
      expect((await call(invoicesApi.DELETE, '/api/invoices', { token: admin, method: 'DELETE', body: { id: unpaid.id } })).status).toBe(200);
      expect((await rewardsOf(andi.id)).map((r) => [r.status, r.amount, r.invoiceId])).toEqual([['REWARDED', 30000, null]]);

      const paid = await invoice(FX.tenantId, andi.id, 100000);
      await prisma.$transaction((tx) => applyAccumulatedReferralDiscounts(tx, andi.id, FX.tenantId, paid.id, 100000));
      await prisma.invoice.update({ where: { id: paid.id }, data: { status: 'lunas' } });
      await call(invoicesApi.DELETE, '/api/invoices', { token: admin, method: 'DELETE', body: { id: paid.id } });
      expect((await rewardsOf(andi.id)).map((r) => r.status)).toEqual(['REDEEMED']);
    } finally {
      await prisma.referralReward.deleteMany({ where: { beneficiaryId: andi.id } });
      await prisma.invoice.deleteMany({ where: { customerId: andi.id } });
      await prisma.customer.delete({ where: { id: andi.id } });
    }
  });
});

describe('generateReferralCode', () => {
  it('builds a readable, unused code', async () => {
    const code = await generateReferralCode('Ahmad Fauzi!');
    expect(code).toMatch(/^LNB-AHMA-[A-Z0-9]{1,4}$/);
    expect(await prisma.customer.findUnique({ where: { referralCode: code } })).toBeNull();
  });
});
