import { say } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { zoneOf, localeOf } from '@/lib/tenant-zone';
import type { Customer, CustomerRegistration, Invoice } from '@prisma/client';
import prisma from '@/lib/prisma';
import { pushAccount } from '@/lib/router-account';
import { getServerBaseUrl } from '@/lib/server-url';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { sendNotification } from '@/lib/notification-service';
import { discountedInvoiceData, processReferral, redeemReferralRewards } from '@/lib/referral-service';
import { addDays, endOfZonedDay, periodOf, zonedParts } from '@/lib/time';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { formatLongDate } from '@/lib/time';

export interface ApproveResult {
  customer: Customer;
  registration: CustomerRegistration;
  invoice: Invoice | null;
  /** False when the router did not take the PPPoE account (see routerError). */
  routerProvisioned: boolean;
  /** The customer's login details, as sent by WhatsApp. */
  activationText: string;
  routerError?: string;
}

/** A reason the approval cannot go ahead, safe to show to the admin. */
export class RegistrationError extends Error {}

/**
 * Approve a field technician registration, provision MikroTik, calculate prorata,
 * create customer & invoice atomically inside a transaction, and dispatch WhatsApp notifications.
 */
export async function approveRegistration(
  registrationId: string,
  reviewedByStaffId: string,
  tenantId: string
): Promise<ApproveResult> {
  // 1. Get the registration details
  const reg = await prisma.customerRegistration.findFirst({
    where: { id: registrationId, tenantId, status: 'pending' },
    include: { tenant: true, router: true, package: true }
  });

  if (!reg) {
    throw new RegistrationError('Registrasi tidak ditemukan atau sudah diproses sebelumnya.');
  }

  // 2. Duplicate checking for PPPoE Username
  if (reg.pppoeUser) {
    const duplicateCustomer = await prisma.customer.findFirst({
      where: { tenantId, pppoeUser: reg.pppoeUser }
    });
    if (duplicateCustomer) {
      throw new RegistrationError(`Username PPPoE "${reg.pppoeUser}" sudah digunakan oleh pelanggan lain.`);
    }
  }

  // 3. Atomically perform all DB operations
  // The PPPoE check above is a fast path; the unique index (tenantId,
  // pppoeUser) settles two approvals with the same username racing.
  const result = await prisma.$transaction(async (tx) => {
    // Claim the registration first: of two approvals running at the same
    // time only one moves it out of "pending"; the other stops here.
    const claimed = await tx.customerRegistration.updateMany({
      where: { id: registrationId, tenantId, status: 'pending' },
      data: { status: 'approved', reviewedBy: reviewedByStaffId, reviewedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new RegistrationError('Registrasi tidak ditemukan atau sudah diproses sebelumnya.');
    }

    // The ODP may have been removed while this waited, or the port given to someone else.
    if (reg.odpId && !(await tx.odp.findFirst({ where: { id: reg.odpId, tenantId }, select: { id: true } }))) {
      reg.odpId = null;
      reg.odpPort = null;
    }
    const portTaken = !!reg.odpId && reg.odpPort !== null &&
      (await tx.customer.count({ where: { tenantId, odpId: reg.odpId, odpPort: reg.odpPort } })) > 0;
    const portNote = portTaken ? ` (Port ${reg.odpPort} sudah terpakai saat disetujui; tentukan port lain.)` : '';

    // A. Create the Customer
    const newCustomer = await tx.customer.create({
      data: {
        tenantId,
        routerId: reg.routerId,
        packageId: reg.packageId,
        name: reg.nameKtp, // Official KTP name
        phone: reg.phone,
        address: reg.address,
        lat: reg.lat,
        lng: reg.lng,
        idType: reg.idType,
        idNumber: reg.idNumber,
        pppoeUser: reg.pppoeUser,
        pppoePass: reg.pppoePass,
        status: 'active',
        paymentType: reg.paymentType,
        billingMode: reg.billingMode,
        billingDayFixed: reg.billingDayFixed,
        activatedAt: new Date(),
        notes: (reg.notes || `Registrasi Teknisi: ${reg.nickname}`) + portNote,
        odpId: reg.odpId,
        odpPort: portTaken ? null : reg.odpPort,
      }
    });

    // B. Update CustomerRegistration status
    const updatedReg = await tx.customerRegistration.update({
      where: { id: registrationId },
      data: { customerId: newCustomer.id },
    });

    // Process Referral if referralCode is present in registration
    let refereeDiscountAmount = 0;
    if (reg.referralCode) {
      const refResult = await processReferral(tx, newCustomer.id, reg.referralCode);
      if (refResult) {
        refereeDiscountAmount = refResult.refereeDiscountAmount;
      }
    }

    // C. Calculate & Create prorata/initial invoice
    // Billing period in the ISP's time zone:
    // 1 January 01:30 WIB is still December in UTC.
    const tz = zoneOf(reg.tenant);
    const currentPeriod = periodOf(zonedParts(new Date(), tz));
    
    // Read invoice options from Tenant configuration
    const isTaxEnabled = reg.tenant.enablePPN;
    const invoiceOptions = {
      timezone: tz,
      enableProrata: true,
      enableTax: isTaxEnabled,
      taxRate: reg.tenant.ppnRate,
      taxType: reg.tenant.ppnType as 'inclusive' | 'exclusive',
      enableAdminFee: reg.tenant.enableAdminFee,
      adminFeeType: reg.tenant.adminFeeType as 'flat' | 'percent',
      adminFeeValue: reg.tenant.adminFeeValue
    };

    const breakdown = buildInvoiceBreakdown(
      reg.package.price,
      new Date(), // activation date is now
      currentPeriod,
      invoiceOptions
    );

    // Apply Referee Discount if any
    let discountAmount = 0;
    let finalTotalAmount = breakdown.totalAmount;
    if (refereeDiscountAmount > 0) {
      discountAmount = Math.min(refereeDiscountAmount, breakdown.totalAmount);
      finalTotalAmount = Math.max(0, breakdown.totalAmount - discountAmount);
    }

    // Due at the end of the local day, 5 days from now (like the monthly billing job)
    const dueDate = endOfZonedDay(addDays(zonedParts(new Date(), tz), 5), tz);

    const newInvoice = await tx.invoice.create({
      data: {
        tenantId,
        customerId: newCustomer.id,
        period: currentPeriod,
        periodKey: currentPeriod,
        amount: reg.package.price,
        baseAmount: breakdown.baseAmount,
        taxRate: breakdown.taxRate,
        taxAmount: breakdown.taxAmount,
        taxType: breakdown.taxType,
        adminFee: breakdown.adminFee,
        prorataFactor: breakdown.prorataFactor,
        prorataNote: breakdown.prorataNote,
        status: 'terbit',
        dueDate,
        ...(discountAmount > 0
          ? discountedInvoiceData({ discountAmount, finalAmount: finalTotalAmount })
          : { totalAmount: finalTotalAmount, discountAmount }),
      }
    });

    // If Referee Discount was applied, mark the reward as REDEEMED
    // (a first invoice smaller than the reward keeps the rest for later)
    if (discountAmount > 0) {
      const refereeRewards = await tx.referralReward.findMany({
        where: { tenantId, refereeId: newCustomer.id, beneficiaryId: newCustomer.id, status: 'REWARDED' },
        orderBy: { createdAt: 'asc' },
      });
      await redeemReferralRewards(tx, refereeRewards, discountAmount, newInvoice.id);
    }

    // D. Create Activity Log
    await tx.activityLog.create({
      data: {
        tenantId,
        staffId: reviewedByStaffId,
        action: 'field_reg_approved',
        detail: `Menyetujui registrasi teknisi untuk pelanggan ${reg.nameKtp} (PPPoE: ${reg.pppoeUser})`
      }
    });

    // E. Calculate Installation Incentive for Submitter
    if (reg.submittedBy) {
      const profile = await tx.payrollProfile.findUnique({
        where: { staffId: reg.submittedBy }
      });
      if (profile && profile.installIncentive > 0) {
        // Double check to prevent duplicate incentive log for this registration ID
        const existingIncentive = await tx.incentiveLog.findFirst({
          where: {
            tenantId,
            staffId: reg.submittedBy,
            type: 'INSTALLATION_DONE',
            referenceId: reg.id
          }
        });
        if (!existingIncentive) {
          await tx.incentiveLog.create({
            data: {
              tenantId,
              staffId: reg.submittedBy,
              type: 'INSTALLATION_DONE',
              amount: profile.installIncentive,
              referenceId: reg.id
            }
          });
        }
      }
    }

    return { customer: newCustomer, registration: updatedReg, invoice: newInvoice };
  }).catch((err) => {
    if (isUniqueViolation(err)) {
      throw new RegistrationError(`Username PPPoE "${reg.pppoeUser}" sudah digunakan oleh pelanggan lain.`);
    }
    throw err;
  });

  // 4. Provision MikroTik Router (outside the transaction: the customer stays
  // approved; a failure is reported so the admin can sync the router).
  const push = await pushAccount({ ...result.customer, pppoePass: reg.pppoePass, router: reg.router, package: reg.package }, { create: true });
  const routerProvisioned = push.ok;
  const routerError = push.error;
  if (routerError) {
    console.warn(`[Approve Reg] Gagal membuat PPPoE Secret di MikroTik: ${routerError}`);
  }

  // Also handed to staff, who may send it themselves.
  const loginLink = `${getServerBaseUrl(null, reg.tenant)}/client/login`;
  const lang = localeOf(reg.tenant).language;
  const firstBill = formatMoney(result.invoice.totalAmount ?? 0, reg.tenant.currency, lang);
  const firstDue = formatLongDate(result.invoice.dueDate, zoneOf(reg.tenant), lang);
  const activationText = say(lang,
    `🎉 *AKUN INTERNET AKTIF* 🚀\n\nHalo Kak *${result.customer.name}*,\n\nPendaftaran Anda telah disetujui dan layanan internet telah diaktifkan! Berikut detail akun Anda:\n\n• *Username PPPoE:* \`${reg.pppoeUser}\`\n• *Password PPPoE:* \`${reg.pppoePass}\`\n• *Paket:* ${reg.package.name} (${reg.package.speed})\n• *Tagihan Pertama:* ${firstBill} (Jatuh tempo: ${firstDue})\n\nSilakan login ke portal pelanggan untuk memantau penggunaan & tagihan Anda:\n🔗 ${loginLink}\n\nTerima kasih,\n*${reg.tenant.name}*`,
    `🎉 *YOUR INTERNET ACCOUNT IS ACTIVE* 🚀\n\nHello *${result.customer.name}*,\n\nYour registration is approved and your internet service is switched on. Your account:\n\n• *PPPoE username:* \`${reg.pppoeUser}\`\n• *PPPoE password:* \`${reg.pppoePass}\`\n• *Package:* ${reg.package.name} (${reg.package.speed})\n• *First bill:* ${firstBill} (due ${firstDue})\n\nSign in to the customer portal to see your usage and bills:\n🔗 ${loginLink}\n\nThank you,\n*${reg.tenant.name}*`);

  // 5. Tell the customer, but only once the account exists on the router:
  // credentials that do not work yet would only generate complaints.
  if (routerProvisioned) {
    sendNotification(result.customer.id, {
      subject: say(lang, 'AKUN INTERNET AKTIF', 'Your internet account is active'),
      text: activationText
    }).catch((err) => {
      console.error('[Approve Reg] Gagal mengirim notifikasi ke customer:', err);
    });
  }

  return { ...result, routerProvisioned, routerError, activationText };
}
