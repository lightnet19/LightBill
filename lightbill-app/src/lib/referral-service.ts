import { localeOf } from '@/lib/tenant-zone';
import { say } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import prisma, { type PrismaTx } from '@/lib/prisma';
import { sendNotification, sendDirectNotification } from '@/lib/notification-service';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { randomVoucherString } from '@/lib/voucher-codes';
import { commissionableAmount, commissionBasisOf } from '@/lib/commission';

/**
 * Generates a unique, URL-friendly referral code for a customer.
 * Format: LNB-[NAME]-[RANDOM] (e.g., LNB-AHMA-AB3K)
 * 
 * UNIQUENESS POLICY:
 * Referral codes are globally unique (via @unique constraint in schema).
 * Since Light.Bill is single-tenant self-hosted, global uniqueness
 * is equivalent to per-tenant uniqueness in normal operation.
 * No composite unique index is needed.
 */
export async function generateReferralCode(customerName: string): Promise<string> {
  const cleanName = customerName
    .replace(/[^a-zA-Z0-9]/g, '')
    .substring(0, 4)
    .toUpperCase();
  
  let attempts = 0;
  while (attempts < 10) {
    const randomStr = randomVoucherString(4, 'mix1');
    const code = `LNB-${cleanName}-${randomStr}`;
    const exists = await prisma.customer.findUnique({
      where: { referralCode: code }
    });
    if (!exists) return code;
    attempts++;
  }
  // Fallback
  return `LNB-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Processes a referral code during customer registration/approval.
 * Creates the referred relationship and the pending ReferralReward entries.
 */
export async function processReferral(
  tx: PrismaTx, // Prisma Transaction client
  customerId: string,
  referralCodeRaw: string | null | undefined
): Promise<{ refereeDiscountAmount: number } | null> {
  if (!referralCodeRaw) return null;

  const referralCode = referralCodeRaw.trim();
  if (!referralCode) return null;

  // 1. Fetch the new customer details including package and tenant
  const customer = await tx.customer.findUnique({
    where: { id: customerId },
    include: { package: true, tenant: true }
  });

  if (!customer) return null;
  // Already referred: processing again (e.g. a retried approval) must not
  // create a second set of rewards.
  if (customer.referredById) return null;

  const tenant = customer.tenant;
  if (!tenant.referralEnabled) return null;
  const packagePrice = customer.package.price;

  // 2. Find the referrer customer (case-insensitive by comparing uppercased code)
  const referrer = await tx.customer.findFirst({
    where: {
      tenantId: customer.tenantId,
      referralCode: referralCode.toUpperCase()
    }
  });

  // Check validity: referrer must exist, must be different from customer, and referral must be enabled on tenant
  if (!referrer || referrer.id === customer.id) return null;

  // 3. Link the referee (new customer) to the referrer
  await tx.customer.update({
    where: { id: customer.id },
    data: { referredById: referrer.id }
  });

  let refereeDiscountAmount = 0;

  // 4. Create ReferralReward for the Referrer (Pemberi Kode)
  {
    let referrerRewardAmount = 0;
    if (tenant.referralRewardType === 'percentage') {
      referrerRewardAmount = Math.round((tenant.referralRewardValue / 100) * packagePrice);
    } else {
      referrerRewardAmount = Math.round(tenant.referralRewardValue);
    }

    if (referrerRewardAmount > 0) {
      await tx.referralReward.create({
        data: {
          tenantId: customer.tenantId,
          referrerId: referrer.id,
          refereeId: customer.id,
          beneficiaryId: referrer.id,
          status: 'PENDING', // Will unlock when referee pays their first bill
          amount: referrerRewardAmount
        }
      });
    }
  }

  // 5. Create ReferralReward for the Referee (Pendaftar Baru)
  if (tenant.referralRefereeRewardEnabled) {
    let refereeRewardAmount = 0;
    if (tenant.referralRefereeRewardType === 'percentage') {
      refereeRewardAmount = Math.round((tenant.referralRefereeRewardValue / 100) * packagePrice);
    } else {
      refereeRewardAmount = Math.round(tenant.referralRefereeRewardValue);
    }

    if (refereeRewardAmount > 0) {
      refereeDiscountAmount = refereeRewardAmount;
      // The reward is immediately applicable on their first invoice
      await tx.referralReward.create({
        data: {
          tenantId: customer.tenantId,
          referrerId: referrer.id,
          refereeId: customer.id,
          beneficiaryId: customer.id,
          status: 'REWARDED', // Pre-rewarded so it can be redeemed immediately or on next invoice
          amount: refereeRewardAmount
        }
      });
    }
  }

  return { refereeDiscountAmount };
}

/**
 * Triggered when an invoice is fully paid.
 * Unlocks PENDING rewards for referrers who referred this customer.
 */
export async function unlockReferralRewards(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { customer: true, tenant: true }
  });

  if (!invoice || invoice.status !== 'lunas') return;

  // Find all PENDING referral rewards where this paying customer is the referee
  const pendingRewards = await prisma.referralReward.findMany({
    where: {
      tenantId: invoice.tenantId,
      refereeId: invoice.customerId,
      status: 'PENDING'
    },
    include: {
      referrer: true
    }
  });

  if (pendingRewards.length > 0) {
    for (const reward of pendingRewards) {
      // Update status to REWARDED (unlocked for next billing cycle)
      const unlocked = await prisma.referralReward.updateMany({
        where: { id: reward.id, status: 'PENDING' },
        data: { status: 'REWARDED' }
      });
      if (unlocked.count === 0) continue; // by a payment processed at the same time

      // Notify Referrer via WA
      {
        const lang = localeOf(invoice.tenant).language;
        const discount = formatMoney(reward.amount, invoice.tenant.currency, lang);
        const message = say(lang,
          `🎁 *BONUS REFERRAL AKTIF* 🎉\n\nHalo Kak *${reward.referrer.name}*,\n\nPelanggan yang Anda referensikan (*${invoice.customer.name}*) telah melunasi tagihan pertamanya!\n\nAnda mendapatkan diskon sebesar *${discount}* yang akan terakumulasi dan otomatis memotong tagihan Anda pada siklus bulan berikutnya.\n\nTerima kasih telah berbagi layanan *${invoice.tenant.name}*!`,
          `🎁 *REFERRAL BONUS* 🎉\n\nHello *${reward.referrer.name}*,\n\nThe customer you referred (*${invoice.customer.name}*) has paid their first bill!\n\nYou earned a discount of *${discount}*, which is taken off your next bill automatically.\n\nThank you for recommending *${invoice.tenant.name}*!`);
        
        sendNotification(reward.referrer.id, {
          subject: say(lang, 'BONUS REFERRAL AKTIF', 'Referral bonus'),
          text: message
        }).catch((err) => {
          console.error(`[Referral Reward Alert] Gagal kirim WA ke ${reward.referrer.phone}:`, err);
        });
      }
    }
  }

  // 1. Check if customer registered using a Mitra referral slug
  const reg = await prisma.customerRegistration.findFirst({
    where: {
      tenantId: invoice.tenantId,
      customerId: invoice.customerId,
      status: 'approved'
    }
  });

  const basis = commissionBasisOf(invoice.tenant.commissionBasis);
  const commissionable = commissionableAmount(invoice, basis);
  if (reg && reg.referralCode && commissionable > 0) {
    // Find Mitra by slug (case-insensitive)
    const mitra = await prisma.mitra.findFirst({
      where: {
        tenantId: invoice.tenantId,
        slug: reg.referralCode.toLowerCase()
      }
    });

    if (mitra) {
      // One commission per referred customer: refKey is unique per tenant, so
      // two first invoices paid at the same time cannot both credit the
      // mitra. (Commissions recorded before refKey existed are found by the
      // description, which carries the customer id.)
      const refKey = `commission:${invoice.customerId}`;
      // A commission taken back after a cancelled payment counts as none.
      const { _sum } = await prisma.mitraTransaction.aggregate({
        _sum: { amount: true },
        where: {
          tenantId: invoice.tenantId,
          mitraId: mitra.id,
          type: 'commission',
          OR: [{ refKey }, { description: { contains: invoice.customerId } }],
        }
      });
      const existingComm = (_sum.amount ?? 0) > 0;

      const commAmount = Math.round(commissionable * mitra.commissionRate);
      let credited = false;
      if (!existingComm && commAmount > 0) {
        try {
          await prisma.$transaction(async (tx) => {
            await tx.mitraTransaction.create({
              data: {
                tenantId: invoice.tenantId,
                mitraId: mitra.id,
                type: 'commission',
                amount: commAmount,
                refKey,
                description: `Komisi referral pelanggan baru: ${invoice.customer.name} (Ref: ${invoice.customerId})`
              }
            });
            await tx.mitra.update({
              where: { id: mitra.id },
              data: { balance: { increment: commAmount } }
            });
          });
          credited = true;
        } catch (err) {
          if (!isUniqueViolation(err)) throw err; // already credited concurrently
        }
      }

      if (credited) {
          // Notify Mitra via WA
          if (mitra.phone) {
            const lang = localeOf(invoice.tenant).language;
            const commission = formatMoney(commAmount, invoice.tenant.currency, lang);
            const balance = formatMoney(mitra.balance + commAmount, invoice.tenant.currency, lang);
            const message = say(lang,
              `🎁 *KOMISI REFERRAL MASUK* 🎉\n\nHalo Mitra *${mitra.name}*,\n\nPelanggan yang Anda referensikan (*${invoice.customer.name}*) telah melunasi ${basis === 'full_month' ? 'tagihan bulan penuh pertamanya' : 'tagihan pertamanya'}!\n\nAnda mendapatkan komisi sebesar *${commission}* yang telah ditambahkan ke saldo Anda.\n\nSaldo Anda saat ini: *${balance}*.\n\nTerima kasih atas kerja samanya!`,
              `🎁 *REFERRAL COMMISSION* 🎉\n\nHello *${mitra.name}*,\n\nThe customer you referred (*${invoice.customer.name}*) has paid their first ${basis === 'full_month' ? 'full-month bill' : 'bill'}!\n\nA commission of *${commission}* has been added to your balance.\n\nYour balance now: *${balance}*.\n\nThank you for working with us!`);
            
            sendDirectNotification(invoice.tenantId, { phone: mitra.phone }, {
              subject: say(lang, 'KOMISI REFERRAL MASUK', 'Referral commission'),
              text: message
            }).catch((err) => {
              console.error(`[Mitra Referral Alert] Gagal kirim WA ke ${mitra.phone}:`, err);
            });
          }
      }
    }
  }
}


/** Registrations store the code as typed (the sign-up form uppercases it); a partner's slug is lowercase. */
export const slugVariants = (slug: string) => [slug, slug.toUpperCase()];

/**
 * Applies all REWARDED referral rewards to a customer's monthly invoice.
 * Returns the total accumulated discount.
 */
export async function applyAccumulatedReferralDiscounts(
  tx: PrismaTx, // Prisma Transaction client
  customerId: string,
  tenantId: string,
  invoiceId: string,
  billAmount: number
): Promise<{ discountAmount: number; finalAmount: number }> {
  // Find all REWARDED rewards where the customer is the beneficiary
  const rewardedRewards = await tx.referralReward.findMany({
    where: {
      tenantId,
      beneficiaryId: customerId,
      status: 'REWARDED'
    },
    orderBy: { createdAt: 'asc' },
  });

  if (rewardedRewards.length === 0) {
    return { discountAmount: 0, finalAmount: billAmount };
  }

  const totalDiscount = rewardedRewards.reduce((sum: number, r) => sum + r.amount, 0);
  const discountApplied = Math.min(totalDiscount, billAmount);
  const finalAmount = Math.max(0, billAmount - discountApplied);

  if (discountApplied > 0) {
    await redeemReferralRewards(tx, rewardedRewards, discountApplied, invoiceId);
  }

  return { discountAmount: discountApplied, finalAmount };
}

/**
 * Give the referral credit used on an unpaid bill back to the customer: the
 * bill is held or charged anew. Returns the discount that is left on it.
 */
export async function releaseReferralCredit(tx: PrismaTx, invoice: { id: string; discountAmount: number; totalAmount: number | null; amount: number }): Promise<number> {
  const used = await tx.referralReward.findMany({ where: { invoiceId: invoice.id, status: 'REDEEMED' } });
  const credit = Math.min(invoice.discountAmount, used.reduce((sum, r) => sum + r.amount, 0));
  if (used.length === 0) return invoice.discountAmount;
  await tx.referralReward.updateMany({ where: { invoiceId: invoice.id, status: 'REDEEMED' }, data: { status: 'REWARDED', invoiceId: null } });
  await tx.invoice.update({
    where: { id: invoice.id },
    data: { discountAmount: invoice.discountAmount - credit, totalAmount: (invoice.totalAmount ?? invoice.amount) + credit },
  });
  return invoice.discountAmount - credit;
}

/**
 * Invoice fields after a referral discount. A bill the discount covers in full
 * is paid: left open at Rp 0 it cannot be paid (gateways refuse Rp 0) and the
 * customer would be isolated for it. Drafts stay drafts.
 */
export function discountedInvoiceData(ref: { discountAmount: number; finalAmount: number }, status = 'terbit') {
  return {
    totalAmount: ref.finalAmount,
    discountAmount: ref.discountAmount,
    ...(ref.finalAmount === 0 && status !== 'draft'
      ? { status: 'lunas', paidDate: new Date(), paidAmount: 0, method: 'referral', notes: 'Lunas dengan diskon referral' }
      : {}),
  };
}

type RewardRow = { id: string; tenantId: string; referrerId: string; refereeId: string; beneficiaryId: string; amount: number };

/**
 * Marks `amount` worth of rewards as REDEEMED on an invoice, oldest first.
 * A reward that is only partly used is split: the used part is redeemed
 * and the rest stays REWARDED for the next bill, so no credit is lost.
 */
export async function redeemReferralRewards(
  tx: PrismaTx,
  rewards: RewardRow[],
  amount: number,
  invoiceId: string,
): Promise<void> {
  let remaining = amount;
  for (const reward of rewards) {
    if (remaining <= 0) break;
    if (reward.amount <= remaining) {
      await tx.referralReward.update({ where: { id: reward.id }, data: { status: 'REDEEMED', invoiceId } });
      remaining -= reward.amount;
      continue;
    }
    await tx.referralReward.update({ where: { id: reward.id }, data: { status: 'REDEEMED', invoiceId, amount: remaining } });
    await tx.referralReward.create({
      data: {
        tenantId: reward.tenantId,
        referrerId: reward.referrerId,
        refereeId: reward.refereeId,
        beneficiaryId: reward.beneficiaryId,
        status: 'REWARDED',
        amount: reward.amount - remaining,
      },
    });
    remaining = 0;
  }
}
