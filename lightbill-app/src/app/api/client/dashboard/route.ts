import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { fullMonthBreakdown } from '@/lib/payment/advance';
import { computeInvoicePriority } from '@/lib/invoice-priority';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: client.id },
      include: {
        package: {
          select: {
            id: true,
            name: true,
            speed: true,
            price: true,
            type: true,
            fupLimit: true
          }
        },
        odp: {
          select: {
            id: true,
            name: true,
            location: true
          }
        },
        tenant: {
          select: {
            name: true,
            phone: true,
            address: true,
            paymentGateway: true,
            midtransClientKey: true,
            referralEnabled: true,
            enablePPN: true,
            ppnRate: true,
            ppnType: true,
            enableAdminFee: true,
            adminFeeType: true,
            adminFeeValue: true
          }
        },
        invoices: {
          where: { status: { not: 'draft' } }, // not issued yet; may hold internal notes
          orderBy: {
            period: 'desc'
          }
        },
        tickets: {
          orderBy: {
            createdAt: 'desc'
          },
          include: {
            messages: {
              orderBy: {
                createdAt: 'asc'
              }
            }
          }
        }
      }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    // Ambil 10 sesi terakhir untuk riwayat koneksi pelanggan
    const sessions = await prisma.customerSessionHistory.findMany({
      where: {
        customerId: client.id,
        tenantId: client.tenantId
      },
      orderBy: {
        connectedAt: 'desc'
      },
      take: 10
    });

    const serializedSessions = sessions.map((s) => ({
      ...s,
      bytesIn: Number(s.bytesIn),
      bytesOut: Number(s.bytesOut)
    }));

    return NextResponse.json({
      success: true,
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        address: customer.address,
        pppoeUser: customer.pppoeUser,
        pppoePass: customer.pppoePass,
        ipAddress: customer.ipAddress,
        macAddress: customer.macAddress,
        status: customer.status,
        attenuation: customer.attenuation,
        odpPort: customer.odpPort,
        odp: customer.odp,
        package: customer.package,
        tenant: customer.tenant,
        gracePeriodUntil: customer.gracePeriodUntil,
        gracePeriodReason: customer.gracePeriodReason,
        email: customer.email,
        telegramChatId: customer.telegramChatId
      },
      // What one month paid in advance costs, tax and fee included.
      advanceMonthlyTotal: fullMonthBreakdown(customer.package.price, customer.tenant).totalAmount,
      invoices: computeInvoicePriority(customer.invoices).reverse(),
      // Older history lines also carry the technician's incentive amount.
      tickets: customer.tickets.map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({ ...m, message: m.sender === 'Sistem' ? m.message.replace(/ Insentif SLA Rp[\d.,]+ ditambahkan\./, '') : m.message })),
      })),
      sessions: serializedSessions
    });

  } catch (err) {
    console.error('[Client Dashboard API Error]', err);
    return NextResponse.json({ error: 'Gagal memuat data dashboard pelanggan.' }, { status: 500 });
  }
}
