import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';

/** Whether the customer's PPPoE session is up right now, as the router sees it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(req, Action.VIEW_CUSTOMERS);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const customer = await prisma.customer.findFirst({
    where: { id, tenantId: guard.user.tenantId },
    include: { router: true },
  });
  if (!customer) return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  if (!customer.pppoeUser || !customer.router) {
    return Response.json({ error: 'Pelanggan belum punya akun PPPoE di router.' }, { status: 400 });
  }

  try {
    const active = await getRouterClient(customer.router).getPPPoEActiveConnections();
    const session = active.find((a) => a.name === customer.pppoeUser);
    return Response.json(session
      ? { connected: true, address: session.address, mac: session['caller-id'], uptime: session.uptime }
      : { connected: false });
  } catch (err) {
    console.error('[Customer Connection]', err);
    return Response.json({ error: 'Router tidak bisa dihubungi.' }, { status: 502 });
  }
}
