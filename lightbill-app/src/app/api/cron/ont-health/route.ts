import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { pollTenantOnts } from '@/lib/olt/poll';
import { verifyCronRequest } from '@/lib/cron-auth';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';

export const dynamic = 'force-dynamic';


async function runJob(request: NextRequest) {
  try {
    const authError = verifyCronRequest(request);
    if (authError) return authError;

    const tenants = await prisma.tenant.findMany({});
    const now = new Date();
    for (const tenant of tenants) await pollTenantOnts(tenant);

    return NextResponse.json({ success: true, timestamp: now });
  } catch (error) {
    console.error('ONT Health Cron Error:', error);
    return serverError(error, 'api/cron/ont-health');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:ont-health', 540000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
