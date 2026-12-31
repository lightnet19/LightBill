import { NextRequest } from 'next/server';
import { isIPv4 } from 'net';
import prisma from '@/lib/prisma';
import { safeEqual } from '@/lib/payment/verify';
import { rscSafeComment, RSC_IDENTIFIER } from '@/lib/routeros-script';

/**
 * RouterOS script (.rsc) that a router downloads with `/tool fetch` and runs
 * with `/import` to sync the address list of isolated DHCP/static customers.
 *
 * Everything written into the script is either a validated IPv4 address, a
 * whitelisted list name, or a comment reduced to safe characters: customer
 * names come from staff and public registration forms, and the router
 * executes this file verbatim.
 */

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const searchParams = req.nextUrl.searchParams;
    const bearer = req.headers.get('authorization')?.startsWith('Bearer ')
      ? req.headers.get('authorization')!.slice(7)
      : null;
    const token = bearer || searchParams.get('token');

    if (!token) {
      return new Response('Unauthorized: Missing token', { status: 401 });
    }

    const router = await prisma.router.findUnique({ where: { id } });
    if (!router || !router.syncToken || !safeEqual(token, router.syncToken)) {
      return new Response('Unauthorized: Invalid token or router not found', { status: 401 });
    }

    const requestedList = searchParams.get('list') || 'LNB-ISOLIR';
    if (!RSC_IDENTIFIER.test(requestedList)) {
      return new Response('Invalid list name', { status: 400 });
    }
    const isolirList = requestedList;

    const isolatedCustomers = await prisma.customer.findMany({
      where: {
        routerId: id,
        status: 'isolir',
        ipAddress: { not: null },
      },
      select: { ipAddress: true, name: true },
    });

    const timestamp = new Date().toISOString();
    const lines: string[] = [
      '# LNB Automated Address List Sync',
      `# Generated: ${timestamp}`,
      `# Router: ${rscSafeComment(router.name)}`,
      '',
      // 1. Remove entries previously added by this sync
      `/ip firewall address-list remove [find list="${isolirList}" comment~"^LNB-DHCP-SYNC"]`,
    ];

    // 2. Re-add the IPs of currently isolated customers
    for (const cust of isolatedCustomers) {
      const ip = (cust.ipAddress || '').trim();
      if (!isIPv4(ip) || ip === '0.0.0.0' || ip.startsWith('127.')) continue;
      lines.push(`/ip firewall address-list add address=${ip} list="${isolirList}" comment="LNB-DHCP-SYNC - ${rscSafeComment(cust.name)}"`);
    }

    return new Response(lines.join('\n') + '\n', {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="lnb-sync-${router.id.replace(/[^A-Za-z0-9_-]/g, '')}.rsc"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (error) {
    console.error('[Sync Isolir API Error]:', error);
    return new Response('Terjadi kesalahan internal sistem.', { status: 500 });
  }
}
