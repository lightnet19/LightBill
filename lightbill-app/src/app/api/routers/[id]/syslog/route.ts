import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRouterClient, RouterWithConnectionOptions } from '@/lib/mikrotik';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireStaff(request, Action.VIEW_LOGS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const limit = Math.min(1000, Math.max(1, parseInt(searchParams.get('limit') || '100', 10) || 100));

    const router = await prisma.router.findUnique({
      where: {
        id,
        tenantId: user.tenantId,
      },
    });

    if (!router) {
      return NextResponse.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
    }

    const client = getRouterClient(router as RouterWithConnectionOptions);
    const logs = await client.getSyslog(limit);

    return NextResponse.json({ logs });
  } catch (error) {
    console.error('Syslog API Error:', error);
    return NextResponse.json(
      { error: 'Gagal memuat log router.' },
      { status: 500 }
    );
  }
}
