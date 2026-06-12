import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { getRouterClient } from '@/lib/mikrotik';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: client.id },
      select: {
        id: true,
        pppoeUser: true,
        routerId: true,
      },
    });

    if (!customer) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    if (!customer.routerId || !customer.pppoeUser) {
      return NextResponse.json({
        success: true,
        rx: 0,
        tx: 0,
        error: 'Koneksi internet belum dikonfigurasi.',
      });
    }

    const router = await prisma.router.findUnique({
      where: { id: customer.routerId },
    });

    if (!router) {
      return NextResponse.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
    }

    const routerClient = getRouterClient(router);
    const traffic = await routerClient.getInterfaceTraffic(customer.pppoeUser);

    return NextResponse.json({
      success: true,
      interface: customer.pppoeUser,
      rx: traffic.rx,
      tx: traffic.tx,
    });
  } catch (err: any) {
    console.error('[Client Traffic API Error]', err);
    return NextResponse.json({ error: 'Gagal mengambil data monitoring bandwidth.' }, { status: 500 });
  }
}
