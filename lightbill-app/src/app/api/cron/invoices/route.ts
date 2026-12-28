import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { getRouterClient } from '@/lib/mikrotik';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { applyAccumulatedReferralDiscounts, discountedInvoiceData } from '@/lib/referral-service';

import { verifyCronRequest } from '@/lib/cron-auth';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { zonedParts, daysInMonth, periodOf, addMonths, addDays, endOfZonedDay } from '@/lib/time';
import { withCronLock } from '@/lib/cron-lock';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';

export const dynamic = 'force-dynamic';

async function runJob(req: NextRequest) {
  const authError = verifyCronRequest(req);
  if (authError) return authError;

  const startTime = Date.now();
  const summary: Record<string, unknown>[] = [];

  try {
    // 1. Today's calendar date in the ISP's timezone (lib/time.ts)
    const now = new Date();
    const today = zonedParts(now);
    const todayDate = today.day;
    const isLastDayOfMonth = today.day === daysInMonth(today.year, today.month);

    // Current and previous periods (YYYY-MM)
    const currentPeriod = periodOf(today);
    const previousPeriod = periodOf(addMonths(today, -1));

    // 2. Fetch all tenants
    const tenants = await prisma.tenant.findMany();

    for (const tenant of tenants) {
      let generatedCount = 0;
      let isolatedCount = 0;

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

      const options = {
        enableProrata: false, // Invoices generated via regular monthly cron don't use prorata (only new signups do)
        enableTax: tenant.enablePPN,
        taxRate: tenant.ppnRate,
        taxType: tenant.ppnType as 'inclusive' | 'exclusive',
        enableAdminFee: tenant.enableAdminFee,
        adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
        adminFeeValue: tenant.adminFeeValue
      };

      for (const cust of customers) {
        if (!cust.package) continue;

        // Determine the customer's billing day
        let billDay = 1;
        if (cust.billingMode === 'CYCLE') {
          // Fallback to installDate or createdAt if activatedAt is missing
          const anchorDate = cust.activatedAt || cust.installDate || cust.createdAt;
          billDay = zonedParts(new Date(anchorDate)).day;
        } else {
          billDay = cust.billingDayFixed || 1;
        }

        // Determine if today is the billing day (with month-end fallback)
        let isBillingDay = false;
        if (todayDate === billDay) {
          isBillingDay = true;
        } else if (isLastDayOfMonth && billDay > todayDate) {
          isBillingDay = true;
        }

        if (isBillingDay) {
          // Determine period and due date based on paymentType (Prabayar vs Pascabayar)
          const isPrepaid = cust.paymentType === 'prabayar';
          const period = isPrepaid ? currentPeriod : previousPeriod;
          
          // Due Date: Prepaid has 3 days to pay, Postpaid has 5 days to pay
          const dueDays = isPrepaid ? 3 : 5;
          // Due at the end of the local day, dueDays from today.
          const dueDate = endOfZonedDay(addDays(today, dueDays));

          // Check if invoice already exists
          const exist = await prisma.invoice.findFirst({
            where: {
              tenantId: tenant.id,
              customerId: cust.id,
              period,
            },
          });

          if (!exist) {
            const breakdown = buildInvoiceBreakdown(
              cust.package.price,
              cust.activatedAt || cust.installDate,
              period,
              options
            );

            try {
            await prisma.$transaction(async (tx) => {
              const newInvoice = await tx.invoice.create({
                data: {
                  tenantId: tenant.id,
                  customerId: cust.id,
                  period,
                  periodKey: period,
                  amount: cust.package.price,
                  baseAmount: breakdown.baseAmount,
                  taxRate: breakdown.taxRate,
                  taxAmount: breakdown.taxAmount,
                  taxType: breakdown.taxType,
                  adminFee: breakdown.adminFee,
                  totalAmount: breakdown.totalAmount,
                  prorataFactor: breakdown.prorataFactor,
                  prorataNote: breakdown.prorataNote,
                  status: 'terbit', // auto-published
                  dueDate,
                },
              });

              const refResult = await applyAccumulatedReferralDiscounts(
                tx,
                cust.id,
                tenant.id,
                newInvoice.id,
                breakdown.totalAmount
              );

              if (refResult.discountAmount > 0) {
                await tx.invoice.update({
                  where: { id: newInvoice.id },
                  data: discountedInvoiceData(refResult),
                });
              }
            });
            } catch (err) {
              // Another run created this period's invoice first.
              if (isUniqueViolation(err)) continue;
              throw err;
            }

            generatedCount++;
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
            },
          },
        },
      });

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

        // Update MikroTik Router (Set PPPoE Secret Profile to 'isolir' and disconnect active session)
        if (customer.router && customer.pppoeUser) {
          try {
            const client = getRouterClient(customer.router);
            await client.updatePPPoESecret(customer.pppoeUser, {
              profile: 'isolir',
              disabled: false,
            });
            await client.removePPPoEActiveConnection(customer.pppoeUser).catch(() => {});
          } catch (err) {
            console.warn(`[Cron-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${errorMessage(err)}`);
          }
        }

        isolatedCount++;
      }

      // Log actions if any invoices were generated or clients isolated
      if (generatedCount > 0 || isolatedCount > 0) {
        await prisma.activityLog.create({
          data: {
            tenantId: tenant.id,
            action: 'cron_invoice_and_isolir',
            detail: `Cron: Otomatis men-generate ${generatedCount} tagihan dan mengisolir ${isolatedCount} pelanggan tertunggak.`,
          },
        });
      }

      summary.push({ 
        tenantId: tenant.id, 
        tenantName: tenant.name, 
        generatedCount,
        isolatedCount 
      });
    }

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
