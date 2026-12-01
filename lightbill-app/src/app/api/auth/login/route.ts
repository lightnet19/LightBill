import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { compareSync } from 'bcryptjs';
import { issueMfaChallenge } from '@/lib/staff-session';
import { completeStaffLogin } from '@/lib/staff-login';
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
    // Accounts with two-factor authentication get a short-lived challenge
    // instead of a session; /api/auth/login/totp exchanges it for one. The
    // per-account failure counter is reset only after the second factor.
    if (staff.totpEnabledAt) {
      const challenge = await issueMfaChallenge(staff);
      return NextResponse.json({ totpRequired: true, challenge });
    }

    await resetRateLimit(accountKey);
    return completeStaffLogin(req, staff, { issueToken: issueToken === true });
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
