import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    
    // Parameter ?ip= hanya untuk debug di luar produksi; di produksi IP selalu
    // diambil dari header request agar orang lain tidak bisa mencari IP pelanggan.
    let clientIp = process.env.NODE_ENV !== 'production' ? searchParams.get('ip') : null;
    if (!clientIp) {
      const forwardedFor = req.headers.get('x-forwarded-for');
      if (forwardedFor) {
        clientIp = forwardedFor.split(',')[0].trim();
      } else {
        clientIp = req.headers.get('x-real-ip');
      }
    }

    const searchQuery = searchParams.get('query')?.trim();

    const limit = checkRateLimit(`isolir-lookup:${clientIp || 'unknown'}`, 30, 60_000);
    if (!limit.success) {
      return Response.json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' }, { status: 429 });
    }

    // 1. Cari berdasarkan IP terlebih dahulu
    let customer = null;
    if (clientIp && clientIp !== '127.0.0.1') {
      customer = await prisma.customer.findFirst({
        where: {
          ipAddress: clientIp,
          status: 'isolir',
        },
        include: {
          package: true,
          tenant: true,
        },
      });
    }

    // 2. Jika tidak ditemukan dan ada pencarian manual (Customer ID, phone, atau PPPoE user)
    if (!customer && searchQuery) {
      customer = await prisma.customer.findFirst({
        where: {
          status: 'isolir',
          OR: [
            { id: searchQuery },
            { pppoeUser: searchQuery },
            { phone: searchQuery },
          ],
        },
        include: {
          package: true,
          tenant: true,
        },
      });
    }

    if (!customer) {
      return Response.json({
        found: false,
        ip: clientIp,
        message: 'Pelanggan terisolir tidak ditemukan dengan IP atau kata kunci pencarian tersebut.',
      });
    }

    // Ambil semua invoice yang belum terbayar untuk pelanggan ini
    const invoices = await prisma.invoice.findMany({
      where: {
        customerId: customer.id,
        status: { in: ['draft', 'terbit', 'jatuh_tempo', 'isolir'] },
      },
      orderBy: {
        dueDate: 'asc',
      },
    });

    const totalUnpaid = invoices.reduce((sum: number, inv: any) => sum + (inv.amount || 0), 0);

    return Response.json({
      found: true,
      ip: clientIp,
      customer: {
        id: customer.id,
        name: customer.name,
        packageName: customer.package.name,
        packageSpeed: customer.package.speed,
      },
      tenant: {
        name: customer.tenant.name,
        phone: customer.tenant.phone,
      },
      invoices: invoices.map((inv: any) => ({
        id: inv.id,
        period: inv.period,
        amount: inv.amount,
        dueDate: inv.dueDate.toISOString(),
        paymentUrl: inv.paymentUrl,
        status: inv.status,
      })),
      totalUnpaid,
    });
  } catch (error: any) {
    console.error('[Isolir Lookup API Error]:', error);
    return Response.json({ error: 'Terjadi kesalahan pada server.' }, { status: 500 });
  }
}
