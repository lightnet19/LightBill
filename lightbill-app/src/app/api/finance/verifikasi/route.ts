import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getRouterClient } from '@/lib/mikrotik';
import { sendNotification } from '@/lib/notification-service';
import { unlockReferralRewards } from '@/lib/referral-service';
import { can, Action } from '@/lib/permissions';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request);
    if (!user) return unauthorized();

    if (!can(user.role, Action.VERIFY_PAYMENTS)) {
      return NextResponse.json(
        { success: false, error: 'Aksi ditolak! Anda tidak memiliki izin untuk melihat verifikasi pembayaran.' },
        { status: 403 }
      );
    }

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
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    return NextResponse.json({ success: true, verifications });
  } catch (error: any) {
    console.error('Error fetching verifications:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat antrean verifikasi.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request);
    if (!user) return unauthorized();

    // ONLY ADMIN AND KASIR CAN VERIFY (checked via VERIFY_PAYMENTS action)
    if (!can(user.role, Action.VERIFY_PAYMENTS)) {
      return NextResponse.json(
        { success: false, error: 'Aksi ditolak! Hanya Admin dan Kasir yang dapat melakukan verifikasi pembayaran.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { verificationId, action, notes } = body;

    if (!verificationId || !action || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { success: false, error: 'Parameter tidak valid. Diperlukan verificationId dan action ("approve" atau "reject").' },
        { status: 400 }
      );
    }

    const verification = await prisma.manualPaymentVerification.findUnique({
      where: { id: verificationId },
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
      return NextResponse.json({ success: false, error: `Transaksi ini sudah diproses sebelumnya (Status: ${verification.status}).` }, { status: 400 });
    }

    if (action === 'approve') {
      // 1. Update verification record
      await prisma.manualPaymentVerification.update({
        where: { id: verificationId },
        data: {
          status: 'approved',
          verifiedById: user.id,
          notes: notes || 'Bukti bayar sah. Disetujui.'
        }
      });

      // 2. Update Invoice to 'lunas' if exists
      if (verification.invoiceId && verification.invoice) {
        if (verification.invoice.bulkTransactionId) {
          const groupedInvoices = await prisma.invoice.findMany({
            where: { bulkTransactionId: verification.invoice.bulkTransactionId }
          });
          await Promise.all(groupedInvoices.map(async (inv: any) => {
            await prisma.invoice.update({
              where: { id: inv.id },
              data: {
                status: 'lunas',
                paidDate: new Date(),
                paidAmount: inv.totalAmount ?? inv.amount,
                method: 'transfer',
                notes: notes || `Disetujui secara manual (Bulk Advance) oleh ${user.name} (${user.role})`
              }
            });
            await unlockReferralRewards(inv.id);
          }));
        } else {
          await prisma.invoice.update({
            where: { id: verification.invoiceId },
            data: {
              status: 'lunas',
              paidDate: new Date(),
              paidAmount: verification.amount || verification.invoice.amount || 0,
              method: 'transfer',
              notes: notes || `Disetujui secara manual oleh ${user.name} (${user.role})`
            }
          });
          await unlockReferralRewards(verification.invoiceId);
        }
      }

      // 3. Reactivate PPPoE status/MikroTik if isolir and all invoices are paid
      const customer = verification.customer;
      let mikrotikReactivationStatus = 'skipped_not_isolir';

      if (customer.status === 'isolir') {
        const remainingUnpaid = await prisma.invoice.count({
          where: {
            customerId: customer.id,
            status: { in: ['terbit', 'jatuh_tempo'] }
          }
        });

        if (remainingUnpaid === 0 && customer.suspendType !== 'sementara') {
          await prisma.customer.update({
            where: { id: customer.id },
            data: { status: 'active' }
          });

          if (customer.pppoeUser && customer.router && customer.package) {
            try {
              const client = getRouterClient(customer.router);
              const success = await client.updatePPPoESecret(customer.pppoeUser, {
                profile: customer.package.profileName,
                disabled: false
              });

              if (success) {
                await client.removePPPoEActiveConnection(customer.pppoeUser);
                mikrotikReactivationStatus = 'success';
              } else {
                mikrotikReactivationStatus = 'failed_router_rejection';
              }
            } catch (routerErr: any) {
              mikrotikReactivationStatus = `failed_error: ${routerErr.message || routerErr}`;
              console.error('[MikroTik Manual Provisioning Exception]', routerErr);
            }
          }
        } else {
          if (remainingUnpaid > 0) {
            mikrotikReactivationStatus = 'skipped_has_remaining_tunggakan';
          } else if (customer.suspendType === 'sementara') {
            mikrotikReactivationStatus = 'skipped_suspended_temporarily';
          }
        }
      }

      // 4. Send approval WhatsApp notification to customer
      if (customer.phone) {
        let statusNotes = '';
        if (mikrotikReactivationStatus === 'success') {
          statusNotes = '🚀 _Layanan internet Anda telah diaktifkan kembali secara otomatis dalam real-time! Silakan cek koneksi Anda._';
        } else if (mikrotikReactivationStatus === 'skipped_has_remaining_tunggakan') {
          statusNotes = '⚠️ _Pembayaran berhasil diverifikasi, namun Anda masih memiliki tunggakan lain yang belum lunas. Layanan internet Anda akan tetap terisolir sampai seluruh tunggakan dilunasi._';
        } else if (mikrotikReactivationStatus === 'skipped_suspended_temporarily') {
          statusNotes = '⏸️ _Status Anda saat ini sedang Ditangguhkan (Berhenti Sementara). Hubungi admin jika ingin mengaktifkan kembali layanan._';
        } else {
          statusNotes = '📡 _Status internet Anda telah diperbarui._';
        }

        const waMessage = `✅ *PEMBAYARAN VERIFIKASI SUKSES*\n\nHalo Kak *${customer.name}*,\n\nKabar baik! Bukti transfer manual Anda telah selesai ditinjau oleh staf kami dan dinyatakan *SAH & LUNAS*.\n\n• *Status:* ✅ LUNAS (Disetujui)\n• *Jumlah Transfer:* Rp ${(verification.amount || verification.invoice?.amount || 0).toLocaleString('id-ID')}\n• *Pemeriksa:* ${user.name}\n\n${statusNotes}\n\nTerima kasih atas kerja sama Anda!\n*Light.Bill ISP*`;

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

      return NextResponse.json({
        success: true,
        message: 'Pembayaran manual berhasil disahkan dan layanan diaktifkan!',
        mikrotik: mikrotikReactivationStatus
      });

    } else {
      // action === 'reject'
      const rejectReason = notes || 'Bukti bayar tidak cocok / tidak terbaca.';

      // 1. Update verification record
      await prisma.manualPaymentVerification.update({
        where: { id: verificationId },
        data: {
          status: 'rejected',
          verifiedById: user.id,
          notes: rejectReason
        }
      });

      const customer = verification.customer;

      // 2. Send rejection WhatsApp notification to customer
      if (customer.phone) {
        const waMessage = `❌ *VERIFIKASI PEMBAYARAN DITOLAK*\n\nHalo Kak *${customer.name}*,\n\nMohon maaf, setelah melakukan pemeriksaan terhadap bukti transfer manual yang Anda kirimkan, kami tidak dapat menyetujui transaksi tersebut.\n\n• *Status:* ❌ DITOLAK\n• *Alasan:* _${rejectReason}_\n\nJika ini adalah kekeliruan, silakan kirim ulang bukti bayar yang valid atau hubungi Layanan Pelanggan kami untuk bantuan.\n\nTerima kasih,\n*Light.Bill ISP*`;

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

      return NextResponse.json({
        success: true,
        message: 'Bukti pembayaran ditolak dan notifikasi penolakan telah dikirim ke pelanggan.'
      });
    }

  } catch (error: any) {
    console.error('Error processing verification action:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses aksi verifikasi.' },
      { status: 500 }
    );
  }
}
