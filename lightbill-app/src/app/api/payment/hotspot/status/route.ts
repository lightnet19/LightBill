import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  const limited = await limitByIp(req, 'hotspot-status', 60, 60000);
  if (limited) return limited;
  try {
    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token');

    // Tokens are random order ids / gateway tokens; reject anything too short
    // to be one instead of querying for it.
    if (!token || token.length < 16) {
      return Response.json({ error: 'Token/externalId tagihan wajib dicantumkan.' }, { status: 400 });
    }

    // Find invoice by externalId or paymentToken
    const invoice = await prisma.invoice.findFirst({
      where: {
        OR: [
          { externalId: token },
          { paymentToken: token },
          // The invoice page may have opened a newer order for this invoice.
          { paymentTransactions: { some: { externalRef: token } } },
        ]
      }
    });

    if (!invoice) {
      return Response.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    if (invoice.status === 'lunas') {
      // Find the generated voucher linked to this invoice
      const voucher = await prisma.voucher.findFirst({
        where: {
          batch: {
            comment: invoice.id
          }
        },
        include: {
          batch: true
        }
      });

      if (!voucher) {
        return Response.json({
          success: true,
          status: 'PAID',
          message: 'Pembayaran sukses, namun sedang mencetak voucher. Coba lagi dalam 2 detik.'
        });
      }

      return Response.json({
        success: true,
        status: 'PAID',
        username: voucher.username,
        password: voucher.password,
        profileName: voucher.batch.profileName,
        price: voucher.batch.price
      });
    }

    return Response.json({
      success: true,
      status: 'PENDING',
      message: 'Menunggu pembayaran dari pelanggan.'
    });

  } catch (err) {
    console.error('[Hotspot Status Polling Error]', err);
    return Response.json({ error: 'Kesalahan internal server.' }, { status: 500 });
  }
}
