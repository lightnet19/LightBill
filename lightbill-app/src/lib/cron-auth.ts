import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/payment/verify';

/**
 * Verify a cron request.
 *
 * - CRON_SECRET not set  -> 500 (misconfigured; fail closed)
 * - wrong/missing secret -> 401
 * - valid                -> null (continue)
 *
 * The secret is read from `Authorization: Bearer <secret>` (what Vercel Cron
 * sends). The `?secret=` query parameter is accepted only when
 * ALLOW_CRON_QUERY_SECRET=true, because URLs end up in access logs.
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
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const querySecret = process.env.ALLOW_CRON_QUERY_SECRET === 'true'
    ? req.nextUrl.searchParams.get('secret')
    : null;

  if (!safeEqual(bearer, cronSecret) && !safeEqual(querySecret, cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return null; // Authorized
}
