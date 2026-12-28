import { NextRequest, NextResponse } from 'next/server';
import { compareSync } from 'bcryptjs';
import QRCode from 'qrcode';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
import { auditSecurity } from '@/lib/audit';
import { serverError } from '@/lib/http';
import { issueStaffToken, needsTotpSetup, STAFF_COOKIE, staffCookieOptions, TOTP_REQUIRED_ROLES } from '@/lib/staff-session';
import { isRateLimited, recordFailure, tooManyRequests } from '@/lib/rate-limit';
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUri, verifyTotp } from '@/lib/totp';
import { checkStaffSecondFactor, recoveryCodesLeft } from '@/lib/staff-totp';

const GUESS_WINDOW_MS = 15 * 60 * 1000;

/**
 * Two-factor authentication for the signed-in staff member.
 *
 *   GET                         status
 *   POST { action: 'setup' }    new pending secret + QR code
 *   POST { action: 'enable', code }             confirm the app, get recovery codes
 *   POST { action: 'disable', password, code }  turn 2FA off (not when required)
 *   POST { action: 'regenerate', code }         new recovery codes
 *
 * Enabling or disabling revokes the account's other sessions and issues a
 * fresh cookie for this one.
 */
export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const staff = await prisma.staff.findUnique({ where: { id: guard.user.id }, include: { tenant: true } });
  if (!staff) return NextResponse.json({ error: 'Akun tidak ditemukan.' }, { status: 404 });
  return NextResponse.json({
    enabled: !!staff.totpEnabledAt,
    enabledAt: staff.totpEnabledAt,
    recoveryCodesLeft: recoveryCodesLeft(staff.totpRecoveryCodes),
    required: !!staff.tenant.requireAdminTotp && TOTP_REQUIRED_ROLES.includes(staff.role),
    setupRequired: needsTotpSetup(staff, staff.tenant),
  });
}

async function freshSession(staff: Parameters<typeof issueStaffToken>[0] & { tenant: { requireAdminTotp: boolean } }, body: Record<string, unknown>, status = 200) {
  const latest = await prisma.staff.findUnique({ where: { id: staff.id }, include: { tenant: true } });
  if (!latest) return NextResponse.json({ error: 'Akun tidak ditemukan.' }, { status: 404 });
  const token = await issueStaffToken(latest, undefined, { mfaSetup: needsTotpSetup(latest, latest.tenant) });
  const res = NextResponse.json(body, { status });
  res.cookies.set(STAFF_COOKIE, token, staffCookieOptions(60 * 60 * 12));
  return res;
}

export async function POST(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    const staff = await prisma.staff.findUnique({ where: { id: guard.user.id }, include: { tenant: true } });
    if (!staff) return NextResponse.json({ error: 'Akun tidak ditemukan.' }, { status: 404 });
    const actor = { tenantId: staff.tenantId, staffId: staff.id };

    // A borrowed session must not be able to guess the code or password.
    const guesses = `totp-manage:${staff.id}`;
    if ((action === 'disable' || action === 'regenerate') && await isRateLimited(guesses, 5)) {
      return tooManyRequests({ reset: Date.now() + GUESS_WINDOW_MS }, 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.');
    }
    const refused = async (error: string) => {
      await recordFailure(guesses, GUESS_WINDOW_MS);
      return NextResponse.json({ error }, { status: 401 });
    };

    if (action === 'setup') {
      if (staff.totpEnabledAt) return NextResponse.json({ error: '2FA sudah aktif.' }, { status: 409 });
      const secret = generateTotpSecret();
      await prisma.staff.update({ where: { id: staff.id }, data: { totpPendingSecret: secret } });
      const uri = otpauthUri(secret, staff.username, staff.tenant.name || 'Light.Bill');
      const qr = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
      return NextResponse.json({ secret, otpauthUri: uri, qr });
    }

    if (action === 'enable') {
      if (staff.totpEnabledAt) return NextResponse.json({ error: '2FA sudah aktif.' }, { status: 409 });
      if (!staff.totpPendingSecret) return NextResponse.json({ error: 'Mulai penyiapan terlebih dahulu.' }, { status: 400 });
      const step = verifyTotp(staff.totpPendingSecret, String(body.code || ''));
      if (step === null) return NextResponse.json({ error: 'Kode tidak cocok. Pastikan jam ponsel tepat dan coba kode terbaru.' }, { status: 400 });
      const codes = generateRecoveryCodes();
      await prisma.staff.update({
        where: { id: staff.id },
        data: {
          totpSecret: staff.totpPendingSecret,
          totpPendingSecret: null,
          totpEnabledAt: new Date(),
          totpLastStep: step,
          totpRecoveryCodes: JSON.stringify(codes.map((c) => hashRecoveryCode(staff.id, c))),
          tokenVersion: { increment: 1 },
        },
      });
      await auditSecurity(req, 'totp.enable', actor);
      return freshSession(staff, { success: true, recoveryCodes: codes });
    }

    if (action === 'disable') {
      if (!staff.totpEnabledAt) return NextResponse.json({ error: '2FA belum aktif.' }, { status: 409 });
      if (staff.tenant.requireAdminTotp && TOTP_REQUIRED_ROLES.includes(staff.role)) {
        return NextResponse.json({ error: 'ISP mewajibkan 2FA untuk peran Anda; 2FA tidak dapat dimatikan.' }, { status: 403 });
      }
      if (typeof body.password !== 'string' || !compareSync(body.password, staff.passwordHash)) {
        return refused('Password salah.');
      }
      const check = await checkStaffSecondFactor(staff, String(body.code || ''));
      if (!check.ok) return refused('Kode verifikasi salah.');
      await prisma.staff.update({
        where: { id: staff.id },
        data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null, tokenVersion: { increment: 1 } },
      });
      await auditSecurity(req, 'totp.disable', actor);
      return freshSession(staff, { success: true });
    }

    if (action === 'regenerate') {
      if (!staff.totpEnabledAt) return NextResponse.json({ error: '2FA belum aktif.' }, { status: 409 });
      const check = await checkStaffSecondFactor(staff, String(body.code || ''), { allowRecovery: false });
      if (!check.ok) return refused('Kode dari aplikasi authenticator salah.');
      const codes = generateRecoveryCodes();
      await prisma.staff.update({
        where: { id: staff.id },
        data: { totpRecoveryCodes: JSON.stringify(codes.map((c) => hashRecoveryCode(staff.id, c))) },
      });
      await auditSecurity(req, 'totp.recovery_regenerate', actor);
      return NextResponse.json({ success: true, recoveryCodes: codes });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (err) {
    return serverError(err, 'api/auth/totp');
  }
}
