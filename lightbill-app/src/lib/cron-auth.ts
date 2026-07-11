import { NextRequest, NextResponse } from 'next/server';

/**
 * Verifikasi autentikasi request cron job.
 *
 * Strategi fail-secure:
 * - Jika CRON_SECRET TIDAK di-set → tolak dengan 500 (misconfigured, bukan 401)
 * - Jika CRON_SECRET di-set tapi secret salah → tolak dengan 401
 * - Jika secret cocok → return null (lanjutkan eksekusi)
 *
 * Menerima secret via:
 * - Header: `Authorization: Bearer <secret>`
 * - Query: `?secret=<secret>` (untuk Vercel Cron yang tidak support custom headers)
 */
export function verifyCronRequest(req: NextRequest): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error(
      '[Light.Bill Cron] CRON_SECRET tidak dikonfigurasi! ' +
      'Set CRON_SECRET di environment variables. Request ditolak.'
    );
    return NextResponse.json(
      { error: 'Cron endpoint belum dikonfigurasi dengan aman. Set CRON_SECRET di environment variables.' },
      { status: 500 }
    );
  }

  const authHeader = req.headers.get('authorization');
  const secretParam = req.nextUrl.searchParams.get('secret');

  const isAuthorized =
    authHeader === `Bearer ${cronSecret}` ||
    secretParam === cronSecret;

  if (!isAuthorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return null; // Authorized
}
