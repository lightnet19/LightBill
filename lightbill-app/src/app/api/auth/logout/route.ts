import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { STAFF_COOKIE, staffCookieOptions } from '@/lib/staff-session';
import { auditSecurity } from '@/lib/audit';

/**
 * Clear the session cookie. With `{ "all": true }` and a valid token, also
 * revoke every other session of the account (all devices).
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (body?.all === true) {
    const user = await getAuthUser(req);
    if (user && user.actorType === 'staff') {
      await prisma.staff.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
      await auditSecurity(req, 'logout.all', { tenantId: user.tenantId, staffId: user.id });
    }
  }
  const response = NextResponse.json({ success: true, message: 'Logged out successfully' });
  response.cookies.set(STAFF_COOKIE, '', staffCookieOptions(0));
  return response;
}
