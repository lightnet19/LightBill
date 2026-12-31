import { localeOf } from '@/lib/tenant-zone';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import type { Tenant } from '@prisma/client';
import { limitByIp, isRateLimited, recordFailure } from '@/lib/rate-limit';
import { phoneNumbers, waNumber } from '@/lib/phone-format';
import { maskName } from '@/lib/mask';
import { getClientIp } from '@/lib/client-ip';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';

const contact = (t: Tenant) => ({
  name: t.name,
  ...localeOf(t),
  // For the wa.me link, which needs the international form.
  phone: t.phone && waNumber(t.phone, t.country),
});

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    
    const limited = await limitByIp(req, 'isolir-lookup', 30, 60_000);
    if (limited) return limited;

    // Parameter ?ip= hanya untuk debug di luar produksi. Di produksi IP diambil
    // dari header proxy tepercaya (lib/client-ip.ts) agar tidak bisa dipalsukan.
    let clientIp: string | null = process.env.NODE_ENV !== 'production' ? searchParams.get('ip') : null;
    if (!clientIp) {
      const trusted = getClientIp(req);
      clientIp = trusted === 'unknown' ? null : trusted;
    }

    const searchQuery = searchParams.get('query')?.trim();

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

    // 2. Pencarian manual: ID pelanggan / username PPPoE + 4 digit terakhir
    //    nomor HP terdaftar. Percobaan gagal dibatasi per kata kunci.
    if (!customer && searchQuery) {
      const failureKey = `isolir-lookup:q:${searchQuery.toLowerCase()}`;
      if (await isRateLimited(failureKey, 5)) {
        return Response.json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' }, { status: 429 });
      }
      const phone4 = (searchParams.get('phone4') || '').replace(/\D/g, '');
      // Usernames are unique per ISP only: check every match on this server.
      const candidates = phone4.length === 4
        ? await prisma.customer.findMany({
            where: { status: 'isolir', OR: [{ id: searchQuery }, { pppoeUser: searchQuery }] },
            include: { package: true, tenant: true },
          })
        : [];
      const candidate = candidates.find((c) => phoneNumbers(c.phone, c.tenant.country).some((p) => p.endsWith(phone4)));
      if (candidate) {
        customer = candidate;
      } else {
        await recordFailure(failureKey, 15 * 60 * 1000);
      }
    }

    if (!customer) {
      // With one ISP on this server the visitor can still be told whom to contact.
      const tenants = await prisma.tenant.findMany({ take: 2 });
      return Response.json({
        found: false,
        tenant: tenants.length === 1 ? contact(tenants[0]) : null,
        ip: clientIp,
        message: 'Pelanggan terisolir tidak ditemukan dengan IP atau kata kunci pencarian tersebut.',
      });
    }

    // Ambil semua invoice yang belum terbayar untuk pelanggan ini
    const invoices = await prisma.invoice.findMany({
      where: {
        customerId: customer.id,
        status: { in: [...PAYABLE_STATUSES] },
      },
      orderBy: {
        dueDate: 'asc',
      },
    });

    const totalUnpaid = invoices.reduce((sum: number, inv) => sum + invoiceTotal(inv), 0);

    return Response.json({
      found: true,
      ip: clientIp,
      customer: {
        id: customer.id,
        name: maskName(customer.name),
        // Stopped at their own request, not for unpaid bills.
        paused: customer.suspendType === 'sementara',
        packageName: customer.package.name,
        packageSpeed: customer.package.speed,
      },
      tenant: contact(customer.tenant),
      invoices: invoices.map((inv) => ({
        id: inv.id,
        period: inv.period,
        amount: invoiceTotal(inv),
        dueDate: inv.dueDate.toISOString(),
        // The invoice page, not the stored gateway link, which expires within a day.
        paymentUrl: customer.tenant.paymentGateway === 'none' ? null : `/invoice/${inv.id}`,
        status: inv.status,
      })),
      totalUnpaid,
    });
  } catch (error) {
    console.error('[Isolir Lookup API Error]:', error);
    return Response.json({ error: 'Terjadi kesalahan pada server.' }, { status: 500 });
  }
}
