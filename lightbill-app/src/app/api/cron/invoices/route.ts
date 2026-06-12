import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { getRouterClient } from '@/lib/mikrotik';
import { applyAccumulatedReferralDiscounts } from '@/lib/referral-service';

export const revalidate = 0;

export async function POST(req: NextRequest) {
  // Authentication check using CRON_SECRET
  const authHeader = req.headers.get('authorization');
  const secretParam = req.nextUrl.searchParams.get('secret');
  
  if (process.env.CRON_SECRET) {
    const isAuthorized = 
      (authHeader === `Bearer ${process.env.CRON_SECRET}`) || 
      (secretParam === process.env.CRON_SECRET);
      
    if (!isAuthorized) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const startTime = Date.now();
  const summary: any[] = [];

  try {
    // 1. Get current date in Asia/Jakarta (UTC+7)
    const now = new Date();
    const jakartaTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const todayDate = jakartaTime.getUTCDate();
    const todayMonth = jakartaTime.getUTCMonth(); // 0-11
    const todayYear = jakartaTime.getUTCFullYear();

    // Check if today is the last day of the month
    const nextDay = new Date(jakartaTime.getTime() + 24 * 60 * 60 * 1000);
    const isLastDayOfMonth = nextDay.getUTCDate() === 1;

    // Format current and previous periods (YYYY-MM)
    const currentPeriod = `${todayYear}-${String(todayMonth + 1).padStart(2, '0')}`;
    const prevDate = new Date(todayYear, todayMonth - 1, 1);
    const previousPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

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
          billDay = new Date(anchorDate).getUTCDate();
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
          const dueDate = new Date(jakartaTime.getTime() + dueDays * 24 * 60 * 60 * 1000);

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

            await prisma.$transaction(async (tx: any) => {
              const newInvoice = await tx.invoice.create({
                data: {
                  tenantId: tenant.id,
                  customerId: cust.id,
                  period,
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
                  data: {
                    totalAmount: refResult.finalAmount,
                    discountAmount: refResult.discountAmount,
                  }
                });
              }
            });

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
          } catch (err: any) {
            console.warn(`[Cron-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${err.message}`);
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

  } catch (error: any) {
    console.error('[Cron Invoices Error]', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// Support GET requests for easy testing/manual trigger with secret parameter
export async function GET(req: NextRequest) {
  return POST(req);
}
