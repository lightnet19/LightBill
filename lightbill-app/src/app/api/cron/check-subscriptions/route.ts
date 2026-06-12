import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(req: NextRequest) {
  // Check for CRON_SECRET security if configured in environment
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    const { searchParams } = new URL(req.url);
    const key = searchParams.get('key');
    if (key !== cronSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  try {
    const now = new Date();

    // 1. Expire trials
    const expiredTrials = await prisma.subscription.findMany({
      where: {
        status: 'trial',
        trialEndsAt: { lt: now }
      },
      select: { id: true, tenantId: true }
    });

    // 2. Expire active subscriptions
    const expiredActives = await prisma.subscription.findMany({
      where: {
        status: 'active',
        currentPeriodEnd: { lt: now }
      },
      select: { id: true, tenantId: true }
    });

    const totalTrials = expiredTrials.length;
    const totalActives = expiredActives.length;
    const allExpiredIds = [...expiredTrials.map(s => s.id), ...expiredActives.map(s => s.id)];

    if (allExpiredIds.length > 0) {
      await prisma.$transaction([
        prisma.subscription.updateMany({
          where: { id: { in: allExpiredIds } },
          data: { status: 'suspended' }
        }),
        // Create activity logs for each expired tenant
        ...expiredTrials.map(s => prisma.activityLog.create({
          data: {
            tenantId: s.tenantId,
            action: 'subscription_expired_trial',
            detail: 'Masa uji coba gratis (trial) 14 hari telah kedaluwarsa. Layanan ditangguhkan.'
          }
        })),
        ...expiredActives.map(s => prisma.activityLog.create({
          data: {
            tenantId: s.tenantId,
            action: 'subscription_expired_active',
            detail: 'Masa aktif langganan bulanan telah kedaluwarsa. Layanan ditangguhkan.'
          }
        }))
      ]);
    }

    return NextResponse.json({
      success: true,
      message: 'Pemindaian masa aktif langganan selesai.',
      expiredTrialsProcessed: totalTrials,
      expiredActivesProcessed: totalActives,
      totalSuspended: allExpiredIds.length
    });

  } catch (error: any) {
    console.error('[Cron Check Subscriptions Error]', error);
    return NextResponse.json({ success: false, error: 'Gagal menjalankan pemindaian langganan.' }, { status: 500 });
  }
}
