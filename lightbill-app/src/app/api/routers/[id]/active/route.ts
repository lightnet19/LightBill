import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.MONITOR_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const router = await prisma.router.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  try {
    const client = getRouterClient(router);
    const rawActiveConnections = await client.getPPPoEActiveConnections();
    const activeConnections = rawActiveConnections.map(conn => ({
      ...conn,
      bytesIn: conn.bytesIn !== undefined ? Number(conn.bytesIn) : undefined,
      bytesOut: conn.bytesOut !== undefined ? Number(conn.bytesOut) : undefined,
    }));

    return Response.json({
      success: true,
      routerName: router.name,
      activeConnections,
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal mengambil data koneksi aktif.',
    }, { status: 502 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const router = await prisma.router.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  try {
    const { name } = await req.json();
    if (!name) {
      return Response.json({ error: 'Username PPPoE aktif wajib diisi.' }, { status: 400 });
    }

    const client = getRouterClient(router);
    const success = await client.removePPPoEActiveConnection(name);

    if (!success) {
      throw new Error('Gagal memutus koneksi aktif di router.');
    }

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'active_connection_disconnect',
        detail: `Memutus koneksi PPPoE aktif untuk user ${name} pada router ${router.name}`,
      },
    });

    return Response.json({
      success: true,
      message: `Koneksi aktif untuk ${name} berhasil diputus.`,
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal memutus koneksi aktif.',
    }, { status: 502 });
  }
}
