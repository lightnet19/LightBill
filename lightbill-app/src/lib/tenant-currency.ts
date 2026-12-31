import prisma from '@/lib/prisma';
import { DEFAULT_CURRENCY } from '@/lib/countries';

/** Every supported gateway charges in Rupiah; the simulator only pretends to. */
export const gatewayAccepts = (gateway: string, currency: string): boolean =>
  currency === DEFAULT_CURRENCY || gateway === 'none' || gateway === 'simulator';

/**
 * Whether an ISP already has amounts on record. They are stored without their
 * currency, so changing it then would turn Rp 150.000 into US$ 1,500.
 */
export async function hasAmounts(tenantId: string): Promise<boolean> {
  const one = { where: { tenantId }, select: { id: true } } as const;
  const found = await Promise.all([
    prisma.package.findFirst(one), prisma.invoice.findFirst(one), prisma.expense.findFirst(one), prisma.voucherBatch.findFirst(one),
    prisma.mitraTransaction.findFirst(one), prisma.referralReward.findFirst(one), prisma.manualPaymentVerification.findFirst(one),
    prisma.payroll.findFirst(one), prisma.payrollProfile.findFirst(one),
  ]);
  return found.some(Boolean);
}
