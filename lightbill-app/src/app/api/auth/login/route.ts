import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { compareSync } from 'bcryptjs';
import { issueStaffToken, STAFF_COOKIE, staffCookieOptions } from '@/lib/staff-session';
import { limitByIp, isRateLimited, recordFailure, resetRateLimit } from '@/lib/rate-limit';
import { auditSecurity } from '@/lib/audit';

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_ACCOUNT = 5;

export async function POST(req: NextRequest) {
  try {
    const limited = await limitByIp(req, 'login', 10, 60000);
    if (limited) return limited;

    const { username, password, issueToken } = await req.json();
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 });
    }

    // Per-account limit on failed attempts (independent of client IP).
    const accountKey = `login:user:${username.trim().toLowerCase()}`;
    if (await isRateLimited(accountKey, MAX_FAILURES_PER_ACCOUNT)) {
      return NextResponse.json(
        { error: 'Terlalu banyak percobaan login untuk akun ini. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    // Cari Staff Tenant
    const staff = await prisma.staff.findFirst({
      where: {
        username,
        isActive: true,
      },
      include: {
        tenant: true
      }
    });

    if (!staff || !compareSync(password, staff.passwordHash)) {
      await recordFailure(accountKey, FAILURE_WINDOW_MS);
      if (staff) await auditSecurity(req, 'login.failure', { tenantId: staff.tenantId, staffId: staff.id }, 'password salah');
      return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 });
    }
    await resetRateLimit(accountKey);
    await auditSecurity(req, 'login.success', { tenantId: staff.tenantId, staffId: staff.id });

    // Generate JWT token
    const token = await issueStaffToken(staff);

    // Buat log login
    await prisma.activityLog.create({
      data: {
        tenantId: staff.tenantId,
        staffId: staff.id,
        action: 'login',
        detail: `${staff.name} login sebagai ${staff.role}`,
      },
    });

    const response = NextResponse.json({
      // Browsers rely on the HttpOnly cookie only. API clients that need a
      // Bearer token must ask for it explicitly with { "issueToken": true }.
      ...(issueToken === true ? { token } : {}),
      user: {
        id: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        avatar: staff.avatar,
        tenantId: staff.tenantId,
        tenantName: staff.tenant.name,
        tenantSlug: staff.tenant.slug,
        isPlatformAdmin: false
      },
    });

    response.cookies.set(STAFF_COOKIE, token, staffCookieOptions(60 * 60 * 12));

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
