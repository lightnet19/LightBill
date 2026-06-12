import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRouterClient, RouterWithConnectionOptions } from '@/lib/mikrotik';
import { getAuthUser } from '@/lib/auth';

export const revalidate = 0;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '100', 10);

    const router = await prisma.router.findUnique({
      where: {
        id,
        tenantId: user.tenantId,
      },
    });

    if (!router) {
      return NextResponse.json({ error: 'Router not found' }, { status: 404 });
    }

    const client = getRouterClient(router as RouterWithConnectionOptions);
    const logs = await client.getSyslog(limit);

    return NextResponse.json({ logs });
  } catch (error: any) {
    console.error('Syslog API Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch syslog', details: error.message },
      { status: 500 }
    );
  }
}
