import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';
import { limitByIp, isRateLimited, recordFailure, resetRateLimit } from '@/lib/rate-limit';
import { auditSecurity } from '@/lib/audit';
import { completeStaffLogin } from '@/lib/staff-login';
import { checkStaffSecondFactor } from '@/lib/staff-totp';

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_ACCOUNT = 5;

/**
 * Second login step for accounts with two-factor authentication: exchange
 * the challenge from /api/auth/login plus a TOTP or recovery code for a
 * session. Wrong codes count toward the same per-account lockout as wrong
 * passwords.
 */
export async function POST(req: NextRequest) {
  try {
    const limited = await limitByIp(req, 'login', 10, 60000);
    if (limited) return limited;

    const { challenge, code, issueToken } = await req.json().catch(() => ({}));
    if (typeof challenge !== 'string' || typeof code !== 'string' || !code.trim()) {
      return NextResponse.json({ error: 'Kode verifikasi wajib diisi.' }, { status: 400 });
    }

    const payload = await verifyToken(challenge);
    if (!payload || payload.type !== 'staff_mfa' || typeof payload.id !== 'string') {
      return NextResponse.json({ error: 'Sesi login kedaluwarsa. Masukkan password lagi.', restart: true }, { status: 401 });
    }

    const staff = await prisma.staff.findFirst({ where: { id: payload.id, isActive: true }, include: { tenant: true } });
    if (!staff || staff.tokenVersion !== payload.ver || !staff.totpEnabledAt) {
      return NextResponse.json({ error: 'Sesi login kedaluwarsa. Masukkan password lagi.', restart: true }, { status: 401 });
    }

    const accountKey = `login:user:${staff.username.trim().toLowerCase()}`;
    if (await isRateLimited(accountKey, MAX_FAILURES_PER_ACCOUNT)) {
      return NextResponse.json(
        { error: 'Terlalu banyak percobaan login untuk akun ini. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    const result = await checkStaffSecondFactor(staff, code);
    if (!result.ok) {
      await recordFailure(accountKey, FAILURE_WINDOW_MS);
      await auditSecurity(req, 'login.failure', { tenantId: staff.tenantId, staffId: staff.id }, 'kode 2FA salah');
      return NextResponse.json({ error: 'Kode verifikasi salah atau sudah dipakai.' }, { status: 401 });
    }
    await resetRateLimit(accountKey);

    const detail = result.method === 'recovery'
      ? `2FA: kode cadangan (sisa ${result.remainingRecoveryCodes})`
      : '2FA: aplikasi authenticator';
    return completeStaffLogin(req, staff, { issueToken: issueToken === true, detail });
  } catch (error) {
    console.error('Login TOTP error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
