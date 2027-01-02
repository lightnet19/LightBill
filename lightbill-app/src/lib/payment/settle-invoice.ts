import { formatMoney } from '@/lib/money';
import { say, type Language } from '@/lib/i18n';
import { tenantLocale } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import { pushAccount } from '@/lib/router-account';
import { unlockReferralRewards } from '@/lib/referral-service';
import { collectionFee } from '@/lib/commission-fee';

/**
 * Single path for marking invoices as paid ("lunas").
 *
 * Every caller (manual payment, transfer-proof verification, payment-gateway
 * webhooks) goes through settleInvoices so that:
 *   - the paid transition is atomic and idempotent (a webhook retried or
 *     processed twice in parallel settles each invoice exactly once);
 *   - the received amount is checked against what is owed when known;
 *   - referral rewards are unlocked and isolated customers reactivated the
 *     same way everywhere.
 * Side effects outside the database (router, notifications) run after the
 * database update and never undo it.
 */

export type SettlementSource = 'manual' | 'verification' | 'gateway';

export interface SettleOptions {
  tenantId: string;
  invoiceIds: string[];
  source: SettlementSource;
  /** Payment method stored on the invoice (tunai, transfer, qris, ...). */
  method: string;
  /** Gateway name for gateway settlements (midtrans, xendit, tripay, ...). */
  gateway?: string;
  /**
   * Total amount actually received for these invoices, when known (gateway
   * callbacks). Settlement is refused if it is less than the amount owed.
   */
  receivedAmount?: number;
  /** Per-invoice amount to record as paid; defaults to the invoice total. */
  paidAmounts?: Record<string, number>;
  notes?: string;
  actor?: { staffId?: string; label: string };
  /** Skip router reactivation (e.g. hotspot voucher purchases). */
  skipReactivation?: boolean;
}

export type ReactivationStatus =
  | 'skipped_not_isolir'
  | 'skipped_has_remaining_tunggakan'
  | 'skipped_suspended_temporarily'
  | 'reactivated_db_only'
  | 'success'
  | 'failed_router_rejection'
  | `failed_error: ${string}`;

export interface SettleResult {
  /** Invoices this call moved to "lunas". */
  settledIds: string[];
  /** Invoices that were already paid (no-op). */
  alreadyPaidIds: string[];
  /** Reactivation outcome per customer whose invoices were settled. */
  reactivation: Record<string, ReactivationStatus>;
}

export class SettlementError extends Error {
  constructor(message: string, readonly code: 'NOT_FOUND' | 'AMOUNT_MISMATCH') {
    super(message);
  }
}

/** Invoice statuses a customer can still pay online. */
export const PAYABLE_STATUSES: readonly string[] = ['terbit', 'jatuh_tempo'];

export const invoiceTotal = (inv: { totalAmount: number | null; amount: number }) =>
  inv.totalAmount ?? inv.amount;

export async function settleInvoices(opts: SettleOptions): Promise<SettleResult> {
  const ids = [...new Set(opts.invoiceIds)];
  const invoices = await prisma.invoice.findMany({
    where: { id: { in: ids }, tenantId: opts.tenantId },
  });
  if (invoices.length !== ids.length) {
    throw new SettlementError('Tagihan tidak ditemukan.', 'NOT_FOUND');
  }

  const unpaid = invoices.filter((inv) => inv.status !== 'lunas');
  const owed = unpaid.reduce((sum, inv) => sum + invoiceTotal(inv), 0);
  if (opts.receivedAmount !== undefined && unpaid.length > 0 && opts.receivedAmount < owed) {
    const { currency } = await tenantLocale(opts.tenantId);
    throw new SettlementError(
      `Nominal diterima (${formatMoney(opts.receivedAmount, currency)}) kurang dari tagihan (${formatMoney(owed, currency)}).`,
      'AMOUNT_MISMATCH'
    );
  }

  const label = opts.gateway ? `${opts.gateway.toUpperCase()} (${opts.method})` : opts.method;
  const defaultNote =
    opts.source === 'gateway' ? `Bayar otomatis via ${label}` :
    opts.source === 'verification' ? `Disetujui manual oleh ${opts.actor?.label ?? 'staf'}` :
    `Dicatat oleh ${opts.actor?.label ?? 'staf'}`;

  // Atomic, conditional transition: only rows still unpaid are updated, so
  // concurrent calls cannot settle (and notify for) the same invoice twice.
  const settledIds: string[] = [];
  const now = new Date();
  // Only money a person took in hand: not a gateway, and not a transfer proof
  // someone merely approved.
  const collector = opts.source === 'manual' && opts.actor?.staffId
    ? await prisma.staff.findFirst({
        where: { id: opts.actor.staffId, tenantId: opts.tenantId },
        select: { id: true, commissionType: true, commissionValue: true, commissionPayout: true, tenant: { select: { cashMethods: true } } },
      })
    : null;
  const handOver = !!collector && collector.tenant.cashMethods.split(',').includes(opts.method);
  await prisma.$transaction(async (tx) => {
    for (const inv of unpaid) {
      const res = await tx.invoice.updateMany({
        where: { id: inv.id, status: { not: 'lunas' } },
        data: {
          status: 'lunas',
          paidDate: now,
          paidAmount: opts.paidAmounts?.[inv.id] ?? invoiceTotal(inv),
          method: opts.method,
          paidById: opts.actor?.staffId ?? null,
          notes: opts.notes || defaultNote,
        },
      });
      if (res.count !== 1) continue;
      settledIds.push(inv.id);
      if (!collector) continue;
      const paid = opts.paidAmounts?.[inv.id] ?? invoiceTotal(inv);
      const entry = { tenantId: opts.tenantId, staffId: collector.id, invoiceId: inv.id, createdById: collector.id };
      if (handOver) await tx.cashEntry.create({ data: { ...entry, kind: 'tagih', amount: paid } });
      const fee = collectionFee(collector, paid);
      if (fee <= 0) continue;
      // Kept from the money in hand; otherwise an incentive that payroll pays.
      if (handOver && collector.commissionPayout === 'potong') {
        await tx.cashEntry.create({ data: { ...entry, kind: 'komisi', amount: -Math.min(fee, paid) } });
      } else {
        await tx.incentiveLog.create({ data: { tenantId: opts.tenantId, staffId: collector.id, type: 'COLLECTION', amount: fee, referenceId: inv.id } });
      }
    }
  });
  const alreadyPaidIds = ids.filter((id) => !settledIds.includes(id));

  for (const id of settledIds) {
    // The bill is paid: a referral problem must not keep the customer isolated.
    try {
      await unlockReferralRewards(id);
    } catch (err) {
      console.error(`[Settlement] Bonus referral tagihan ${id} gagal diproses:`, err);
    }
  }

  const reactivation: Record<string, ReactivationStatus> = {};
  if (!opts.skipReactivation) {
    const customerIds = [...new Set(invoices.filter((i) => settledIds.includes(i.id)).map((i) => i.customerId))];
    for (const customerId of customerIds) {
      reactivation[customerId] = await reactivateIfClear(customerId);
    }
  }

  if (settledIds.length > 0) {
    await prisma.activityLog.create({
      data: {
        tenantId: opts.tenantId,
        staffId: opts.actor?.staffId ?? null,
        action: 'invoice_settled',
        detail: `Tagihan [${settledIds.join(', ')}] LUNAS (${opts.source}, ${label}). Reaktivasi: ${Object.values(reactivation).join(', ') || '-'}`,
      },
    });
  }

  return { settledIds, alreadyPaidIds, reactivation };
}

/**
 * Restore an isolated customer when nothing overdue remains and the customer
 * is not on a voluntary temporary suspension. Bills that are not due yet (the
 * new month, or months opened for an advance payment) do not isolate anyone,
 * so they must not keep a customer isolated either.
 */
export async function reactivateIfClear(customerId: string): Promise<ReactivationStatus> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: { router: true, package: true },
  });
  if (!customer || customer.status !== 'isolir') return 'skipped_not_isolir';
  if (customer.suspendType === 'sementara') return 'skipped_suspended_temporarily';

  const remainingOverdue = await prisma.invoice.count({
    where: { customerId, OR: [{ status: 'jatuh_tempo' }, { status: 'terbit', dueDate: { lt: new Date() } }] },
  });
  if (remainingOverdue > 0) return 'skipped_has_remaining_tunggakan';

  await prisma.customer.update({ where: { id: customerId }, data: { status: 'active' } });

  if (!customer.pppoeUser || !customer.router) return 'reactivated_db_only';
  const push = await pushAccount({ ...customer, status: 'active' });
  if (push.ok) return 'success';
  console.error(`[Reactivation] ${customer.pppoeUser}: ${push.error}`);
  return `failed_error: ${push.error}`;
}

/** Customer-facing sentence describing a reactivation outcome. */
export function reactivationNote(status: ReactivationStatus | undefined, lang: Language): string {
  switch (status) {
    case 'success':
    case 'reactivated_db_only':
      return say(lang, '🚀 _Layanan internet Anda telah diaktifkan kembali secara otomatis. Silakan cek koneksi Anda._', '🚀 _Your internet service has been restored automatically. Please check your connection._');
    case 'skipped_has_remaining_tunggakan':
      return say(lang, '⚠️ _Pembayaran berhasil diverifikasi, namun Anda masih memiliki tunggakan lain yang belum lunas. Layanan internet Anda akan tetap terisolir sampai seluruh tunggakan dilunasi._', '⚠️ _Your payment is confirmed, but other bills are still unpaid. Your service stays suspended until all of them are paid._');
    case 'skipped_suspended_temporarily':
      return say(lang, '⏸️ _Status Anda saat ini sedang Ditangguhkan (Berhenti Sementara). Hubungi admin jika ingin mengaktifkan kembali layanan._', '⏸️ _Your service is paused (temporary stop). Contact us when you want it switched on again._');
    default:
      return say(lang, '📡 _Status internet Anda telah diperbarui._', '📡 _Your internet status has been updated._');
  }
}
