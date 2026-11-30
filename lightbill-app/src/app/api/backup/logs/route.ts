import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.EXPORT_BACKUP);
    if (!guard.ok) return guard.response;
    const user = guard.user;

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
