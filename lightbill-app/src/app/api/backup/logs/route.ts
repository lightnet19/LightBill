import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser, unauthorized, forbidden } from '@/lib/auth';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user) return unauthorized();
    if (!['owner', 'admin'].includes((user.role || '').toLowerCase())) return forbidden();

    const logs = await prisma.backupLog.findMany({
      where: {
        tenantId: user.tenantId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 50,
    });

    return NextResponse.json(logs);
  } catch (error: any) {
    console.error('Error fetching backup logs:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
