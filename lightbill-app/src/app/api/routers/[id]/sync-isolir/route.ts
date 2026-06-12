import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const searchParams = req.nextUrl.searchParams;
    const token = searchParams.get('token');

    if (!token) {
      return new Response('Unauthorized: Missing token', { status: 401 });
    }

    // Cari router berdasarkan id dan syncToken
    const router = await prisma.router.findFirst({
      where: {
        id,
        syncToken: token,
      },
    });

    if (!router) {
      return new Response('Unauthorized: Invalid token or router not found', { status: 401 });
    }

    const isolirList = searchParams.get('list') || 'LNB-ISOLIR';

    // Cari semua pelanggan terisolir yang terhubung ke router ini dan memiliki IP Address
    const isolatedCustomers = await prisma.customer.findMany({
      where: {
        routerId: id,
        status: 'isolir',
        ipAddress: {
          not: null,
        },
      },
      select: {
        ipAddress: true,
        name: true,
      },
    });

    // Buat script RouterOS (.rsc)
    const timestamp = new Date().toISOString();
    let rscContent = `# LNB Automated Address List Sync\n`;
    rscContent += `# Generated: ${timestamp}\n`;
    rscContent += `# Router: ${router.name}\n\n`;

    // 1. Bersihkan address-list lama yang ditandai comment LNB-DHCP-SYNC
    rscContent += `/ip firewall address-list remove [find list="${isolirList}" comment="LNB-DHCP-SYNC"]\n`;

    // 2. Tambah kembali address-list untuk IP pelanggan yang saat ini terisolir
    isolatedCustomers.forEach((cust: any) => {
      if (cust.ipAddress) {
        const cleanIp = cust.ipAddress.trim();
        // Skip IP kosong atau invalid
        if (cleanIp && cleanIp !== '0.0.0.0' && cleanIp !== '127.0.0.1') {
          const cleanName = cust.name.replace(/"/g, "'");
          rscContent += `/ip firewall address-list add address=${cleanIp} list="${isolirList}" comment="LNB-DHCP-SYNC - ${cleanName}"\n`;
        }
      }
    });

    return new Response(rscContent, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="lnb-sync-${id}.rsc"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (error: any) {
    console.error('[Sync Isolir API Error]:', error);
    return new Response('Internal Server Error', { status: 500 });
  }
}
