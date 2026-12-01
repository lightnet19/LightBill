import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import prisma from '@/lib/prisma';
import { issueStaffToken, MAX_SESSION_AGE_SECONDS, needsTotpSetup, STAFF_COOKIE, staffCookieOptions } from '@/lib/staff-session';
import { isSameOriginRequest } from '@/lib/csrf';

export async function POST(req: NextRequest) {
  try {
    // Bearer for API clients; the HttpOnly cookie (with CSRF check) for the dashboard.
    const authHeader = req.headers.get('authorization');
    const viaBearer = !!authHeader?.startsWith('Bearer ');
    const cookieToken = req.cookies.get(STAFF_COOKIE)?.value;
    if (!viaBearer && (!cookieToken || !isSameOriginRequest(req))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const payload = await verifyToken(viaBearer ? authHeader!.slice(7) : cookieToken!);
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

    // Recomputed on every refresh so a 2FA requirement cannot be shed by refreshing.
    const token = await issueStaffToken(staff, authTime, { mfaSetup: needsTotpSetup(staff, staff.tenant) });
    // The token is only echoed to Bearer clients; browser sessions never see it.
    const response = NextResponse.json(viaBearer ? { token } : { success: true });
    response.cookies.set(STAFF_COOKIE, token, staffCookieOptions(60 * 60 * 12));
    return response;
  } catch (error) {
    console.error('Refresh token error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
