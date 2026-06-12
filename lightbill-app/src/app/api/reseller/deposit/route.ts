import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { sendDirectNotification } from '@/lib/notification-service';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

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

    // Dummy payment instructions (bank details) of the tenant
    const paymentMethods = [
      { bank: 'Bank BCA', accountNo: '8415-099-291', holder: mitra.tenant.name },
      { bank: 'Bank Mandiri', accountNo: '137-00-29104-92', holder: mitra.tenant.name },
      { bank: 'DANA / OVO', accountNo: mitra.tenant.phone || '0812-3456-7890', holder: mitra.tenant.name }
    ];

    return NextResponse.json({
      success: true,
      deposits,
      paymentMethods,
      balance: mitra.balance
    });
  } catch (error: any) {
    console.error('[Reseller Deposit GET Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat data deposit.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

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

    if (!amount || amount <= 0 || !senderBank || !senderName) {
      return NextResponse.json(
        { success: false, error: 'Data konfirmasi transfer tidak lengkap.' },
        { status: 400 }
      );
    }

    const depAmount = parseInt(amount);

    // Create a 0-amount transaction record representing the pending request so it shows in history
    const pendingTx = await prisma.mitraTransaction.create({
      data: {
        tenantId: mitra.tenantId,
        mitraId: mitra.id,
        type: 'deposit',
        amount: 0, // 0 amount so it doesn't affect balance until approved
        description: `[PENDING] Konfirmasi Rp ${depAmount.toLocaleString('id-ID')} via ${senderBank} a/n ${senderName}. Ket: ${notes || '-'}`
      }
    });

    // Send WhatsApp notification to Admin/Tenant Owner
    const adminPhone = mitra.tenant.phone;
    if (adminPhone) {
      const message = `🔔 *KONFIRMASI DEPOSIT MITRA/RESELLER*\n\n` +
                      `Nama Mitra: *${mitra.name}*\n` +
                      `Slug/Ref: *${mitra.slug}*\n` +
                      `Nominal: *Rp ${depAmount.toLocaleString('id-ID')}*\n` +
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
  } catch (error: any) {
    console.error('[Reseller Deposit POST Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses konfirmasi deposit.' },
      { status: 500 }
    );
  }
}
