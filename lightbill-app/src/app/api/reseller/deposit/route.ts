import { formatMoney } from '@/lib/money';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireReseller } from '@/lib/auth';
import { sendDirectNotification } from '@/lib/notification-service';
import { serverError } from '@/lib/http';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';

export async function GET(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id },
      include: {
        tenant: {
          select: {
            name: true,
            phone: true
          }
        }
      }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Data Mitra tidak ditemukan.' }, { status: 404 });
    }

    // Fetch deposit-only transactions
    const deposits = await prisma.mitraTransaction.findMany({
      where: {
        tenantId: mitra.tenantId,
        mitraId: mitra.id,
        type: 'deposit'
      },
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json({
      success: true,
      deposits,
      // The ISP's own contact; there is no bank account on record to show.
      contact: { name: mitra.tenant.name, phone: mitra.tenant.phone },
      balance: mitra.balance
    });
  } catch (error) {
    console.error('[Reseller Deposit GET Error]', error);
    return serverError(error, 'api/reseller/deposit', 'Gagal memuat data deposit.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id },
      include: {
        tenant: true
      }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Data Mitra tidak ditemukan.' }, { status: 404 });
    }

    const body = await request.json();
    const { amount, senderBank, senderName, notes } = body;

    const depAmount = Number(amount);
    if (!Number.isInteger(depAmount) || depAmount <= 0 || !senderBank || !senderName) {
      return NextResponse.json(
        { success: false, error: 'Data konfirmasi transfer tidak lengkap.' },
        { status: 400 }
      );
    }

    // Every confirmation sends the ISP a WhatsApp message.
    const limit = await rateLimit(`reseller-deposit:${mitra.id}`, 5, 60 * 60 * 1000);
    if (!limit.success) return tooManyRequests(limit, 'Terlalu banyak konfirmasi deposit. Coba lagi nanti.');

    // Create a 0-amount transaction record representing the pending request so it shows in history
    const pendingTx = await prisma.mitraTransaction.create({
      data: {
        tenantId: mitra.tenantId,
        mitraId: mitra.id,
        type: 'deposit',
        amount: 0, // 0 amount so it doesn't affect balance until approved
        description: `[PENDING] Konfirmasi ${formatMoney(depAmount, user.currency)} via ${senderBank} a/n ${senderName}. Ket: ${notes || '-'}`
      }
    });

    // Send WhatsApp notification to Admin/Tenant Owner
    const adminPhone = mitra.tenant.phone;
    if (adminPhone) {
      const message = `🔔 *KONFIRMASI DEPOSIT MITRA/RESELLER*\n\n` +
                      `Nama Mitra: *${mitra.name}*\n` +
                      `Slug/Ref: *${mitra.slug}*\n` +
                      `Nominal: *${formatMoney(depAmount, user.currency)}*\n` +
                      `Transfer Via: *${senderBank}*\n` +
                      `Pengirim: *${senderName}*\n` +
                      `Keterangan: ${notes || '-'}\n\n` +
                      `Silakan periksa mutasi rekening Anda dan setujui deposit di panel admin Light.Bill.`;
      
      try {
        await sendDirectNotification(mitra.tenantId, { phone: adminPhone }, {
          subject: 'KONFIRMASI DEPOSIT MITRA/RESELLER',
          text: message
        });
      } catch (waErr) {
        console.warn('Gagal mengirim notifikasi WA ke admin:', waErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Konfirmasi transfer berhasil dikirim. Menunggu verifikasi admin.',
      transaction: pendingTx
    });
  } catch (error) {
    console.error('[Reseller Deposit POST Error]', error);
    return serverError(error, 'api/reseller/deposit', 'Gagal memproses konfirmasi deposit.');
  }
}
