/**
 * Undo a payment that staff recorded by mistake, together with what followed
 * from it: the collector's cash and commission, referral bonuses and a
 * partner's commission. Money a gateway received stays.
 */
import prisma from '@/lib/prisma';

export class CancelError extends Error {
  constructor(message: string, readonly status: 404 | 409) {
    super(message);
  }
}

export async function cancelPayment(opts: { tenantId: string; invoiceId: string; staffId: string; reason: string }) {
  const { tenantId, invoiceId, staffId, reason } = opts;
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, tenantId }, include: { customer: { select: { name: true } } } });
    if (!invoice) throw new CancelError('Tagihan tidak ditemukan.', 404);
    if (invoice.status !== 'lunas') throw new CancelError('Tagihan ini belum lunas.', 409);
    if (invoice.method === 'referral' || !invoice.paidAmount) {
      throw new CancelError('Tagihan ini lunas tanpa uang (diskon), jadi tidak ada pembayaran yang dibatalkan.', 409);
    }
    const online = await tx.paymentTransaction.findFirst({
      where: { tenantId, status: 'paid', OR: [{ invoiceId }, { invoiceIds: { contains: `"${invoiceId}"` } }] },
      select: { id: true },
    });
    if (online) throw new CancelError('Tagihan ini dibayar lewat payment gateway. Uangnya sudah diterima, jadi tidak bisa dibatalkan di sini.', 409);

    // Conditional, so that two clicks reverse it once.
    const reopened = await tx.invoice.updateMany({
      where: { id: invoiceId, status: 'lunas' },
      data: {
        status: invoice.dueDate < new Date() ? 'jatuh_tempo' : 'terbit',
        paidDate: null, paidAmount: null, method: null, paidById: null,
        notes: `Pembayaran dibatalkan: ${reason}`,
      },
    });
    if (reopened.count === 0) throw new CancelError('Tagihan ini belum lunas.', 409);

    // Ledgers are never edited: an opposite entry cancels what is there.
    const cash = await tx.cashEntry.groupBy({ by: ['staffId', 'kind'], where: { tenantId, invoiceId }, _sum: { amount: true } });
    for (const row of cash) {
      if (!row._sum.amount) continue;
      await tx.cashEntry.create({ data: { tenantId, staffId: row.staffId, kind: row.kind, amount: -row._sum.amount, invoiceId, note: reason, createdById: staffId } });
    }
    const fees = await tx.incentiveLog.groupBy({ by: ['staffId'], where: { tenantId, type: 'COLLECTION', referenceId: invoiceId }, _sum: { amount: true } });
    for (const row of fees) {
      if (!row._sum.amount) continue;
      await tx.incentiveLog.create({ data: { tenantId, staffId: row.staffId, type: 'COLLECTION', amount: -row._sum.amount, referenceId: invoiceId } });
    }

    await tx.manualPaymentVerification.updateMany({
      where: { tenantId, status: 'approved', OR: [{ invoiceId }, { invoiceIds: { contains: `"${invoiceId}"` } }] },
      data: { status: 'rejected', notes: `Pembayaran dibatalkan: ${reason}` },
    });

    // Bonuses for a first payment go only if no other payment remains.
    let partnerDebit = 0;
    const otherPaid = await tx.invoice.count({ where: { tenantId, customerId: invoice.customerId, status: 'lunas', paidAmount: { gt: 0 } } });
    if (otherPaid === 0) {
      await tx.referralReward.updateMany({
        where: { tenantId, refereeId: invoice.customerId, beneficiaryId: { not: invoice.customerId }, status: 'REWARDED' },
        data: { status: 'PENDING' },
      });
      const commissions = await tx.mitraTransaction.findMany({
        where: { tenantId, type: 'commission', amount: { gt: 0 }, refKey: `commission:${invoice.customerId}` },
      });
      for (const c of commissions) {
        partnerDebit += c.amount;
        // Frees the key: paying again credits the partner again.
        await tx.mitraTransaction.update({ where: { id: c.id }, data: { refKey: `void:${c.id}` } });
        await tx.mitraTransaction.create({
          data: { tenantId, mitraId: c.mitraId, type: 'commission', amount: -c.amount, description: `Komisi ditarik, pembayaran dibatalkan: ${invoice.customer.name} (Ref: ${invoice.customerId})` },
        });
        await tx.mitra.update({ where: { id: c.mitraId }, data: { balance: { decrement: c.amount } } });
      }
    }

    await tx.activityLog.create({
      data: {
        tenantId, staffId, action: 'invoice_payment_cancelled',
        detail: `Membatalkan pembayaran tagihan ${invoice.period} ${invoice.customer.name} (${invoice.paidAmount}, ${invoice.method ?? '-'}). Alasan: ${reason}`,
      },
    });
    return { invoice, partnerDebit };
  });
}
