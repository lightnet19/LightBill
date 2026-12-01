import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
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
    const pools = await client.getIpPools();

    return Response.json({
      success: true,
      pools,
    });
  } catch (error) {
    console.error(`[Router API Error] Failed to get IP pools for router ID: ${id}`);
    console.error(`  Router Name: ${router.name}`);
    console.error(`  Host: ${router.host}:${router.port}`);
    console.error(`  Version: ${router.version}`);
    console.error(`  Bridge URL: ${router.bridgeUrl || 'N/A'}`);
    console.error(`  Error Message: ${errorMessage(error)}`);
    console.error(`  Error Stack:`, error instanceof Error ? error.stack : error);

    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal mengambil data IP pool router.',
    }, { status: 502 });
  }
}
