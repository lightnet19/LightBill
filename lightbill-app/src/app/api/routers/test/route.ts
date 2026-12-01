import type { Router } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

// Test connection of an existing router
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');

  if (!id) {
    return Response.json({ error: 'Router ID wajib disertakan.' }, { status: 400 });
  }

  const router = await prisma.router.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  try {
    const client = getRouterClient(router);
    const isOnline = await client.ping();

    // Update status in local database
    const updated = await prisma.router.update({
      where: { id },
      data: {
        isOnline,
        lastCheck: new Date(),
      },
    });

    // Add activity log
    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'router_ping',
        detail: `Tes koneksi router ${router.name}: ${isOnline ? 'ONLINE' : 'OFFLINE'}`,
      },
    });

    return Response.json({
      success: true,
      isOnline,
      lastCheck: updated.lastCheck,
    });
  } catch (error) {
    // If it fails, update as offline
    await prisma.router.update({
      where: { id },
      data: {
        isOnline: false,
        lastCheck: new Date(),
      },
    });

    return Response.json({
      success: true,
      isOnline: false,
      error: errorMessage(error) || 'Gagal terhubung ke router.',
    });
  }
}

// Test connection of a temporary (unsaved) router configuration
export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const { 
      host, 
      port, 
      username, 
      password, 
      version, 
      bridgeUrl,
      publicHost,
      publicPort,
      vpnHost,
      vpnPort,
      tunnelUrl,
      connectionMode
    } = body;

    if (!host || !username) {
      return Response.json({ error: 'Host dan Username wajib diisi.' }, { status: 400 });
    }

    // Mock a prisma Router object for the client factory
    const mockRouter = {
      host,
      port: parseInt(port) || 443,
      username,
      password,
      version: version || 'v7',
      bridgeUrl: bridgeUrl || null,
      publicHost: publicHost || null,
      publicPort: publicPort ? parseInt(publicPort) : null,
      vpnHost: vpnHost || null,
      vpnPort: vpnPort ? parseInt(vpnPort) : null,
      tunnelUrl: tunnelUrl || null,
      connectionMode: connectionMode || 'auto',
    };

    // An unsaved router: the client factory only reads the connection fields.
    const client = getRouterClient(mockRouter as unknown as Router);
    const isOnline = await client.ping();

    return Response.json({
      success: true,
      isOnline,
    });
  } catch (error) {
    return Response.json({
      success: true,
      isOnline: false,
      error: errorMessage(error) || 'Koneksi gagal.',
    });
  }
}
