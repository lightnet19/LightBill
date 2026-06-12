import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id: customerId } = await params;
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '30', 10);
    const skip = (page - 1) * limit;

    // Pastikan customer milik tenant yang sama
    const customer = await prisma.customer.findFirst({
      where: {
        id: customerId,
        tenantId: user.tenantId
      }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    const [sessions, total] = await prisma.$transaction([
      prisma.customerSessionHistory.findMany({
        where: {
          customerId,
          tenantId: user.tenantId
        },
        orderBy: {
          connectedAt: 'desc'
        },
        skip,
        take: limit,
        include: {
          router: {
            select: { name: true }
          }
        }
      }),
      prisma.customerSessionHistory.count({
        where: {
          customerId,
          tenantId: user.tenantId
        }
      })
    ]);

    const serializedSessions = sessions.map((session: any) => ({
      ...session,
      bytesIn: Number(session.bytesIn),
      bytesOut: Number(session.bytesOut),
    }));

    return NextResponse.json({
      sessions: serializedSessions,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error: any) {
    console.error('Customer Sessions API Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch sessions', details: error.message },
      { status: 500 }
    );
  }
}
