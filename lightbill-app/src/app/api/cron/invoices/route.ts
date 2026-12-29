import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { billingDay, billingOptions, createMonthlyInvoice } from '@/lib/monthly-invoice';
import { pushAccount } from '@/lib/router-account';
import { subscriberWhere } from '@/lib/hotspot-customer';

import { verifyCronRequest } from '@/lib/cron-auth';
import { zonedParts, daysInMonth, periodOf, addMonths, addDays, endOfZonedDay, startOfZonedDay } from '@/lib/time';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';

export const dynamic = 'force-dynamic';

/** CronLock row that keeps when this job last finished (not a lock). */
const LAST_RUN = 'cron:invoices:last-run';
const MAX_CATCH_UP_DAYS = 31;

async function runJob(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;

  const startTime = Date.now();
  const summary: Record<string, unknown>[] = [];

  try {
    // 1. Today's calendar date in the ISP's timezone (lib/time.ts)
    const now = new Date();
    const today = zonedParts(now);

    // Every day since the last run, so customers whose billing day fell while
    // the server was down are still billed. The first run bills today only.
    const lastRun = await prisma.cronLock.findUnique({ where: { name: LAST_RUN } });
    const days = [today];
    if (lastRun) {
      const last = startOfZonedDay(zonedParts(lastRun.lockedUntil));
      for (let back = 1; back <= MAX_CATCH_UP_DAYS; back++) {
        const day = addDays(today, -back);
        if (startOfZonedDay(day) <= last) break;
        days.unshift(day);
      }
    }

    // 2. Fetch all tenants
    const tenants = await prisma.tenant.findMany();

    for (const tenant of tenants) {
      let generatedCount = 0;
      let isolatedCount = 0;
      let routerFailed = 0;
      const failed: string[] = [];

      // Fetch active/isolated customers for this tenant
      const customers = await prisma.customer.findMany({
        where: {
          tenantId: tenant.id,
          status: { in: ['active', 'isolir'] },
          ...subscriberWhere,
        },
        include: {
          package: true,
          router: true,
        },
      });

      // Invoices generated via the regular monthly cron don't use prorata (only new signups do)
      const options = billingOptions(tenant);

      for (const cust of customers) {
        if (!cust.package) continue;

        const billDay = billingDay(cust);

        for (const day of days) {
          // On the billing day, or the last day of a month that is too short for it
          if (day.day !== Math.min(billDay, daysInMonth(day.year, day.month))) continue;

          // Determine period and due date based on paymentType (Prabayar vs Pascabayar)
          const isPrepaid = cust.paymentType === 'prabayar';
          const period = periodOf(isPrepaid ? day : addMonths(day, -1));
          
          // Due Date: Prepaid has 3 days to pay, Postpaid has 5 days to pay
          const dueDays = isPrepaid ? 3 : 5;
          // Due at the end of the local day, dueDays from today.
          const dueDate = endOfZonedDay(addDays(today, dueDays));

          // Days of a temporary stop are not billed (lib/monthly-invoice.ts)
          // One customer's problem must not leave the rest unbilled.
          try {
            if (await createMonthlyInvoice(cust, period, dueDate, cust.activatedAt || cust.installDate, options)) {
              generatedCount++;
            }
          } catch (err) {
            console.error(`[Cron Invoices] ${cust.id} ${period}:`, err);
            failed.push(`${cust.name} (${period})`);
          }
        }
      }

      // 3. Process automatic isolation for overdue invoices
      // Find all unpaid invoices that are past due date, excluding customers within grace period
      const overdueInvoices = await prisma.invoice.findMany({
        where: {
          tenantId: tenant.id,
          status: { in: ['terbit', 'jatuh_tempo'] },
          dueDate: { lt: now },
          customer: {
            status: 'active',
            AND: [subscriberWhere],
            OR: [
              { gracePeriodUntil: null },
              { gracePeriodUntil: { lt: now } }
            ]
          },
        },
        include: {
          customer: {
            include: {
              router: true,
              package: true,
            },
          },
        },
      });

      const isolated = new Set<string>();
      for (const inv of overdueInvoices) {
        const customer = inv.customer;
        
        // Update Invoice Status to jatuh_tempo
        await prisma.invoice.update({
          where: { id: inv.id },
          data: { status: 'jatuh_tempo' },
        });

        // Update Customer Status to isolir in DB
        await prisma.customer.update({
          where: { id: customer.id },
          data: { status: 'isolir' },
        });

        // Isolate on the router once per customer, however many bills are overdue
        if (isolated.has(customer.id)) continue;
        isolated.add(customer.id);
        // One entry per customer: the daily report counts them.
        await prisma.activityLog.create({ data: { tenantId: tenant.id, action: 'customer_isolir', detail: `Mengisolir ${customer.name}: tagihan jatuh tempo` } });
        const push = await pushAccount({ ...customer, status: 'isolir' });
        if (!push.ok) {
          routerFailed++;
          console.warn(`[Cron-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${push.error}`);
        }

        isolatedCount++;
      }

      // Log actions if any invoices were generated or clients isolated
      if (generatedCount > 0 || isolatedCount > 0 || failed.length > 0) {
        await prisma.activityLog.create({
          data: {
            tenantId: tenant.id,
            action: 'cron_invoice_and_isolir',
            detail: `Cron: Otomatis men-generate ${generatedCount} tagihan dan mengisolir ${isolatedCount} pelanggan tertunggak.` +
              (routerFailed > 0 ? ` ${routerFailed} isolir belum diterima router dan dicoba lagi otomatis.` : '') +
              (failed.length > 0 ? ` GAGAL membuat tagihan untuk: ${failed.slice(0, 20).join(', ')}${failed.length > 20 ? `, dan ${failed.length - 20} lainnya` : ''}. Buat lewat tombol generate tagihan.` : ''),
          },
        });
      }

      summary.push({ 
        tenantId: tenant.id, 
        tenantName: tenant.name, 
        generatedCount,
        isolatedCount,
        failedCount: failed.length,
      });
    }

    await prisma.cronLock.upsert({ where: { name: LAST_RUN }, create: { name: LAST_RUN, lockedUntil: now }, update: { lockedUntil: now } });

    const duration = Date.now() - startTime;
    return NextResponse.json({ success: true, duration: `${duration}ms`, summary });

  } catch (error) {
    console.error('[Cron Invoices Error]', error);
    return serverError(error, 'api/cron/invoices');
  }
}

/**
 * Cron entry points (GET for Vercel Cron, POST for crontab/curl). Requests
 * must carry CRON_SECRET; overlapping runs of this job are skipped.
 */
export async function POST(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;
  const outcome = await withCronLock('cron:invoices', 1800000, () => runJob(req));
  if (!outcome.ran) {
    return NextResponse.json({ success: false, skipped: 'Job sedang berjalan.' }, { status: 409 });
  }
  return outcome.result;
}

export async function GET(req: NextRequest) {
  return POST(req);
}
