import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, signToken } from '@/lib/jwt';
import prisma from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const token = authHeader.slice(7);
    const payload = await verifyToken(token);
    if (!payload || payload.type !== 'staff' || typeof payload.id !== 'string' || !payload.id) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    let newToken = '';
    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, tenantId: payload.tenantId, isActive: true },
      include: { tenant: true }
    });
    if (!staff) {
      return NextResponse.json({ error: 'User is inactive or not found' }, { status: 401 });
    }
    newToken = await signToken({
      id: staff.id,
      username: staff.username,
      role: staff.role,
      tenantId: staff.tenantId,
      type: 'staff'
    }, '12h');

    return NextResponse.json({ token: newToken });
  } catch (error) {
    console.error('Refresh token error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
