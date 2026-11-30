import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import prisma from '@/lib/prisma';
import { issueStaffToken, MAX_SESSION_AGE_SECONDS, STAFF_COOKIE, staffCookieOptions } from '@/lib/staff-session';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const payload = await verifyToken(authHeader.slice(7));
    if (!payload || payload.type !== 'staff' || typeof payload.id !== 'string' || !payload.id) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    // Refresh cannot extend a session indefinitely: require a password login
    // at least every MAX_SESSION_AGE_SECONDS. Tokens issued before authTime
    // existed fall back to their issue time.
    const authTime = typeof payload.authTime === 'number' ? payload.authTime : payload.iat;
    const now = Math.floor(Date.now() / 1000);
    if (typeof authTime !== 'number' || now - authTime > MAX_SESSION_AGE_SECONDS) {
      return NextResponse.json({ error: 'Sesi kedaluwarsa, silakan login ulang.' }, { status: 401 });
    }

    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, tenantId: payload.tenantId, isActive: true },
      include: { tenant: true }
    });
    if (!staff || (typeof payload.ver === 'number' ? payload.ver : 0) !== staff.tokenVersion) {
      return NextResponse.json({ error: 'User is inactive or not found' }, { status: 401 });
    }

    const token = await issueStaffToken(staff, authTime);
    const response = NextResponse.json({ token });
    response.cookies.set(STAFF_COOKIE, token, staffCookieOptions(60 * 60 * 12));
    return response;
  } catch (error) {
    console.error('Refresh token error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
