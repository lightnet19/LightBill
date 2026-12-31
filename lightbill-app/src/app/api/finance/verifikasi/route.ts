import { formatMoney } from '@/lib/money';
import { NextResponse } from 'next/server';
import { ispName } from '@/lib/isp-name';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { sendNotification } from '@/lib/notification-service';
import { parseInvoiceIds } from '@/lib/payment/orders';
import { oldestUnpaidInvoice } from '@/lib/bot-billing';
import { invoiceTotal, settleInvoices, reactivationNote, type ReactivationStatus } from '@/lib/payment/settle-invoice';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { auditSecurity } from '@/lib/audit';

/** The bills a receipt pays: its own list, else the invoice's advance-payment group. */
async function billedInvoiceIds(tenantId: string, invoiceIds: string | null, invoice: { id: string; bulkTransactionId: string | null }) {
  const listed = parseInvoiceIds(invoiceIds);
  if (listed.length > 0) return listed;
  if (!invoice.bulkTransactionId) return [invoice.id];
  return (await prisma.invoice.findMany({ where: { bulkTransactionId: invoice.bulkTransactionId, tenantId }, select: { id: true } })).map((i) => i.id);
}

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VERIFY_PAYMENTS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const verifications = await prisma.manualPaymentVerification.findMany({
      where: { tenantId: user.tenantId },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            pppoeUser: true,
          }
        },
        invoice: true,
        verifiedBy: { select: { name: true, role: true } },
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // What the transfer has to cover, tax and fees included, for every month paid.
    const withTotals = await Promise.all(verifications.map(async (v) => {
      if (!v.invoice) return { ...v, billTotal: null };
      const ids = await billedInvoiceIds(user.tenantId, v.invoiceIds, v.invoice);
      const bills = await prisma.invoice.findMany({ where: { id: { in: ids }, tenantId: user.tenantId }, select: { totalAmount: true, amount: true } });
      return { ...v, billTotal: bills.reduce((sum, i) => sum + invoiceTotal(i), 0) };
    }));

    return NextResponse.json({ success: true, verifications: withTotals });
  } catch (error) {
    console.error('Error fetching verifications:', error);
    return serverError(error, 'api/finance/verifikasi', 'Gagal memuat antrean verifikasi.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VERIFY_PAYMENTS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { verificationId, action, notes } = body;

    if (!verificationId || !action || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { success: false, error: 'Parameter tidak valid. Diperlukan verificationId dan action ("approve" atau "reject").' },
        { status: 400 }
      );
    }

    const verification = await prisma.manualPaymentVerification.findFirst({
      where: { id: verificationId, tenantId: user.tenantId },
      include: {
        customer: {
          include: {
            router: true,
            package: true,
          }
        },
        invoice: true,
      }
    });

    if (!verification) {
      return NextResponse.json({ success: false, error: 'Data verifikasi tidak ditemukan.' }, { status: 404 });
    }

    if (verification.status !== 'pending') {
      return NextResponse.json({ success: false, error: `Transaksi ini sudah diproses sebelumnya (Status: ${verification.status}).` }, { status: 409 });
    }

    if (action === 'approve') {
      // A receipt that names no bill pays the oldest open one. Without any
      // open bill there is nothing to approve: "sah & lunas" would be untrue.
      const target = verification.invoice ?? (await oldestUnpaidInvoice(verification.customerId));
      if (!target) {
        return NextResponse.json({ success: false, error: 'Pelanggan ini tidak punya tagihan yang belum lunas. Buat tagihannya dahulu, atau tolak bukti ini.' }, { status: 409 });
      }

      // Claim the verification atomically so concurrent approvals cannot
      // process it twice.
      const claim = await prisma.manualPaymentVerification.updateMany({
        where: { id: verificationId, status: 'pending' },
        data: {
          status: 'approved',
          verifiedById: user.id,
          notes: notes || 'Bukti bayar sah. Disetujui.'
        }
      });
      if (claim.count === 0) {
        return NextResponse.json({ success: false, error: 'Transaksi ini sudah diproses sebelumnya.' }, { status: 409 });
      }

      // Settle the invoice (or every invoice of a bulk advance payment).
      const customer = verification.customer;
      let mikrotikReactivationStatus: ReactivationStatus = 'skipped_not_isolir';
      let settled: string[] = [];
      // Back in the queue when nothing was settled, so the receipt is not lost.
      const reopen = () => prisma.manualPaymentVerification.updateMany({
        where: { id: verificationId, status: 'approved' },
        data: { status: 'pending', verifiedById: null, notes: verification.notes },
      });
      try {
        // The receipt lists the invoices it pays. Receipts from before that
        // list existed fall back to the invoice's advance-payment group.
        const invoiceIds = await billedInvoiceIds(user.tenantId, verification.invoiceIds, target);
        const isBulk = invoiceIds.length > 1;
        const result = await settleInvoices({
          tenantId: user.tenantId,
          invoiceIds,
          source: 'verification',
          method: 'transfer',
          // The bill total is recorded as paid: the amount on the receipt is
          // only an OCR reading (or our own estimate), never a confirmed figure.
          notes: notes || `Disetujui secara manual${isBulk ? ' (Bulk Advance)' : ''} oleh ${user.name} (${user.role})`,
          actor: { staffId: user.id, label: user.name },
        });
        if (result.settledIds.length === 0) {
          await reopen();
          return NextResponse.json({ success: false, error: 'Tagihan untuk bukti ini sudah lunas sebelumnya. Periksa kemungkinan pembayaran ganda, lalu tolak bukti ini.' }, { status: 409 });
        }
        settled = result.settledIds;
        mikrotikReactivationStatus = result.reactivation[customer.id] ?? 'skipped_not_isolir';
      } catch (err) {
        await reopen();
        throw err;
      }
      if (!verification.invoiceId) {
        await prisma.manualPaymentVerification.update({ where: { id: verificationId }, data: { invoiceId: target.id } });
      }

      // 4. Send approval WhatsApp notification to customer
      if (customer.phone) {
        const paid = await prisma.invoice.aggregate({ where: { id: { in: settled }, tenantId: user.tenantId }, _sum: { paidAmount: true } });
        const statusNotes = reactivationNote(mikrotikReactivationStatus);

        const waMessage = `✅ *PEMBAYARAN VERIFIKASI SUKSES*\n\nHalo Kak *${customer.name}*,\n\nKabar baik! Bukti transfer manual Anda telah selesai ditinjau oleh staf kami dan dinyatakan *SAH & LUNAS*.\n\n• *Status:* ✅ LUNAS (Disetujui)\n• *Tagihan Dilunasi:* ${formatMoney(paid._sum.paidAmount ?? 0, user.currency)}\n• *Pemeriksa:* ${user.name}\n\n${statusNotes}\n\nTerima kasih atas kerja sama Anda!\n*${await ispName(user.tenantId)}*`;

        sendNotification(customer.id, {
          subject: 'PEMBAYARAN VERIFIKASI SUKSES',
          text: waMessage
        }).catch(err => {
          console.error('[Verification Notification Receipt Error]', err);
        });
      }

      // 5. Create activity log
      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'manual_payment_approve',
          detail: `Persetujuan bukti bayar ID: ${verificationId} (Cust: ${customer.name}) oleh ${user.name}. MikroTik: ${mikrotikReactivationStatus}`
        }
      });

      await auditSecurity(request, 'payment.verify', { tenantId: user.tenantId, staffId: user.id }, `approve verifikasi ${verification.id} (invoice ${target.id})`);
      return NextResponse.json({
        success: true,
        message: 'Pembayaran manual berhasil disahkan dan layanan diaktifkan!',
        mikrotik: mikrotikReactivationStatus
      });

    } else {
      // action === 'reject'
      const rejectReason = notes || 'Bukti bayar tidak cocok / tidak terbaca.';

      // 1. Update verification record (atomic claim, like approve)
      const claim = await prisma.manualPaymentVerification.updateMany({
        where: { id: verificationId, status: 'pending' },
        data: {
          status: 'rejected',
          verifiedById: user.id,
          notes: rejectReason
        }
      });
      if (claim.count === 0) {
        return NextResponse.json({ success: false, error: 'Transaksi ini sudah diproses sebelumnya.' }, { status: 409 });
      }

      const customer = verification.customer;

      // 2. Send rejection WhatsApp notification to customer
      if (customer.phone) {
        const waMessage = `❌ *VERIFIKASI PEMBAYARAN DITOLAK*\n\nHalo Kak *${customer.name}*,\n\nMohon maaf, setelah melakukan pemeriksaan terhadap bukti transfer manual yang Anda kirimkan, kami tidak dapat menyetujui transaksi tersebut.\n\n• *Status:* ❌ DITOLAK\n• *Alasan:* _${rejectReason}_\n\nJika ini adalah kekeliruan, silakan kirim ulang bukti bayar yang valid atau hubungi Layanan Pelanggan kami untuk bantuan.\n\nTerima kasih,\n*${await ispName(user.tenantId)}*`;

        sendNotification(customer.id, {
          subject: 'VERIFIKASI PEMBAYARAN DITOLAK',
          text: waMessage
        }).catch(err => {
          console.error('[Verification Rejection Notification Error]', err);
        });
      }

      // 3. Create activity log
      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'manual_payment_reject',
          detail: `Penolakan bukti bayar ID: ${verificationId} (Cust: ${customer.name}) oleh ${user.name}. Alasan: ${rejectReason}`
        }
      });

      await auditSecurity(request, 'payment.verify', { tenantId: user.tenantId, staffId: user.id }, `reject verifikasi ${verification.id} (invoice ${verification.invoiceId ?? '-'})`);
      return NextResponse.json({
        success: true,
        message: 'Bukti pembayaran ditolak dan notifikasi penolakan telah dikirim ke pelanggan.'
      });
    }

  } catch (error) {
    console.error('Error processing verification action:', error);
    return serverError(error, 'api/finance/verifikasi', 'Gagal memproses aksi verifikasi.');
  }
}
