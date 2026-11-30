import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { applyAccumulatedReferralDiscounts } from '@/lib/referral-service';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const status = req.nextUrl.searchParams.get('status') || '';
  const period = req.nextUrl.searchParams.get('period') || '';
  const search = req.nextUrl.searchParams.get('search') || '';

  const where: Record<string, any> = { tenantId: user.tenantId };
  if (status) where.status = status;
  if (period) where.period = period;
  if (search) {
    where.customer = {
      OR: [
        { name: { contains: search } },
        { pppoeUser: { contains: search } },
        { phone: { contains: search } },
      ],
    };
  }

  try {
    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            pppoeUser: true,
            status: true,
            package: {
              select: {
                id: true,
                name: true,
                profileName: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return Response.json(invoices);
  } catch (error: any) {
    return Response.json({
      success: false,
      error: error.message || 'Gagal mengambil data invoice.',
    }, { status: 200 });
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const { action } = body;

    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId }
    });
    if (!tenant) {
      return Response.json({ error: 'Tenant tidak ditemukan.' }, { status: 404 });
    }

    // ACTION: BATCH GENERATE INVOICES
    if (action === 'generate') {
      const { period, dueDate, enableProrata, enableTax } = body;
      if (!period || !dueDate) {
        return Response.json({ error: 'Periode dan Tanggal Jatuh Tempo wajib diisi.' }, { status: 400 });
      }

      // Fetch all active or isolir customers
      const customers = await prisma.customer.findMany({
        where: {
          tenantId: user.tenantId,
          status: { in: ['active', 'isolir'] },
        },
        include: {
          package: true,
        },
      });

      let generatedCount = 0;
      const parsedDueDate = new Date(dueDate);

      const isTaxEnabled = enableTax !== undefined ? enableTax : tenant.enablePPN;
      const options = {
        enableProrata: enableProrata === true,
        enableTax: isTaxEnabled,
        taxRate: tenant.ppnRate,
        taxType: tenant.ppnType as 'inclusive' | 'exclusive',
        enableAdminFee: tenant.enableAdminFee,
        adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
        adminFeeValue: tenant.adminFeeValue
      };

      for (const cust of customers) {
        // Check if invoice already exists for this customer in this period
        const exist = await prisma.invoice.findFirst({
          where: {
            tenantId: user.tenantId,
            customerId: cust.id,
            period,
          },
        });

        if (!exist) {
          const breakdown = buildInvoiceBreakdown(
            cust.package.price,
            cust.installDate,
            period,
            options
          );

          await prisma.$transaction(async (tx: any) => {
            const newInvoice = await tx.invoice.create({
              data: {
                tenantId: user.tenantId,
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
                dueDate: parsedDueDate,
              },
            });

            const refResult = await applyAccumulatedReferralDiscounts(
              tx,
              cust.id,
              user.tenantId,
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

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'invoice_generate_batch',
          detail: `Generate tagihan periode ${period} secara massal: ${generatedCount} pelanggan baru ditagih`,
        },
      });

      return Response.json({
        success: true,
        message: `Berhasil men-generate ${generatedCount} invoice untuk periode ${period}.`,
      });
    }

    // ACTION: AUTO-ISOLIR OVERDUE ACCOUNTS
    if (action === 'check-isolir') {
      const now = new Date();

      // Find all unpaid invoices that are past due date, excluding customers within grace period
      const overdueInvoices = await prisma.invoice.findMany({
        where: {
          tenantId: user.tenantId,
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

      let isolatedCount = 0;

      for (const inv of overdueInvoices) {
        const customer = inv.customer;
        
        // 1. Update Invoice Status to jatuh_tempo
        await prisma.invoice.update({
          where: { id: inv.id },
          data: { status: 'jatuh_tempo' },
        });

        // 2. Update Customer Status to isolir in DB
        await prisma.customer.update({
          where: { id: customer.id },
          data: { status: 'isolir' },
        });

        // 3. Update MikroTik Router (Set PPPoE Secret Profile to 'isolir')
        try {
          const client = getRouterClient(customer.router);
          if (customer.pppoeUser) {
            await client.updatePPPoESecret(customer.pppoeUser, {
              profile: 'isolir',
              disabled: false, // Keep secret enabled so they connect but redirected
            });
            await client.removePPPoEActiveConnection(customer.pppoeUser).catch(() => {});
          }
        } catch (err: any) {
          console.warn(`[Auto-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${err.message}`);
        }

        isolatedCount++;
      }

      if (isolatedCount > 0) {
        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'isolir_automatic',
            detail: `Proses isolir otomatis berhasil mengisolir ${isolatedCount} pelanggan yang menunggak`,
          },
        });
      }

      return Response.json({
        success: true,
        message: `Pemeriksaan selesai. Berhasil mengisolir ${isolatedCount} pelanggan jatuh tempo.`,
      });
    }

    // DEFAULT ACTION: CREATE SINGLE MANUAL INVOICE
    const { customerId, period, amount, dueDate, status, enableProrata, enableTax } = body;
    if (!customerId || !period || !amount || !dueDate) {
      return Response.json({ error: 'Data tagihan tidak lengkap.' }, { status: 400 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId }
    });
    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    const isTaxEnabled = enableTax !== undefined ? enableTax : tenant.enablePPN;
    const breakdown = buildInvoiceBreakdown(
      parseInt(amount) || 0,
      customer.installDate,
      period,
      {
        enableProrata: enableProrata === true,
        enableTax: isTaxEnabled,
        taxRate: tenant.ppnRate,
        taxType: tenant.ppnType as 'inclusive' | 'exclusive',
        enableAdminFee: tenant.enableAdminFee,
        adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
        adminFeeValue: tenant.adminFeeValue
      }
    );

    let invoice: any;
    await prisma.$transaction(async (tx: any) => {
      const newInvoice = await tx.invoice.create({
        data: {
          tenantId: user.tenantId,
          customerId,
          period,
          amount: parseInt(amount) || 0,
          baseAmount: breakdown.baseAmount,
          taxRate: breakdown.taxRate,
          taxAmount: breakdown.taxAmount,
          taxType: breakdown.taxType,
          adminFee: breakdown.adminFee,
          totalAmount: breakdown.totalAmount,
          prorataFactor: breakdown.prorataFactor,
          prorataNote: breakdown.prorataNote,
          status: status || 'draft',
          dueDate: new Date(dueDate),
        },
      });

      const refResult = await applyAccumulatedReferralDiscounts(
        tx,
        customerId,
        user.tenantId,
        newInvoice.id,
        breakdown.totalAmount
      );

      if (refResult.discountAmount > 0) {
        invoice = await tx.invoice.update({
          where: { id: newInvoice.id },
          data: {
            totalAmount: refResult.finalAmount,
            discountAmount: refResult.discountAmount,
          },
          include: {
            customer: { select: { name: true } },
          },
        });
      } else {
        invoice = await tx.invoice.findUnique({
          where: { id: newInvoice.id },
          include: {
            customer: { select: { name: true } },
          },
        });
      }
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'invoice_create_manual',
        detail: `Membuat tagihan manual ${invoice?.id} untuk pelanggan ${invoice?.customer?.name}`,
      },
    });

    return Response.json({ success: true, invoice });
  } catch (error: any) {
    return Response.json({
      success: false,
      error: error.message || 'Terjadi kesalahan sistem.',
    }, { status: 200 });
  }
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const { id, status, method, notes } = body;

    if (!id || !status) {
      return Response.json({ error: 'ID Tagihan dan Status wajib ditentukan.' }, { status: 400 });
    }

    const invoice = await prisma.invoice.findFirst({
      where: { id, tenantId: user.tenantId },
      include: {
        customer: {
          include: {
            router: true,
            package: true,
          },
        },
      },
    });

    if (!invoice) {
      return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
    }

    const dataToUpdate: Record<string, any> = { status };

    // If invoice is marked Paid (Lunas)
    if (status === 'lunas') {
      dataToUpdate.paidDate = new Date();
      dataToUpdate.paidAmount = invoice.totalAmount ?? invoice.amount;
      dataToUpdate.method = method || 'tunai';
      dataToUpdate.notes = notes || 'Pembayaran diterima';

      // AUTO-REACTIVATION: If customer is isolated, restore to active only if no remaining unpaid invoices
      if (invoice.customer.status === 'isolir' && invoice.customer.suspendType !== 'sementara') {
        const remainingUnpaid = await prisma.invoice.count({
          where: {
            customerId: invoice.customerId,
            status: { in: ['terbit', 'jatuh_tempo'] }, // exclude 'isolir'
            id: { not: id } // exclude the current invoice being paid
          }
        });

        if (remainingUnpaid === 0) {
          // 1. Update Customer status in DB
          await prisma.customer.update({
            where: { id: invoice.customer.id },
            data: { status: 'active' },
          });

          // 2. Update PPPoE Secret Profile back to package's profile on MikroTik
          try {
            const client = getRouterClient(invoice.customer.router);
            if (invoice.customer.pppoeUser) {
              await client.updatePPPoESecret(invoice.customer.pppoeUser, {
                profile: invoice.customer.package.profileName || 'default',
                disabled: false,
              });
            }
          } catch (err: any) {
            console.warn(`[Auto-Reactivation] Gagal mengaktifkan kembali di MikroTik untuk ${invoice.customer.name}: ${err.message}`);
          }
        }
      }
    }

    const updated = await prisma.invoice.update({
      where: { id },
      data: dataToUpdate,
      include: {
        customer: { select: { name: true } },
      },
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'payment_record',
        detail: `Mencatat pembayaran tagihan ${updated.id} (${updated.customer.name}) - Status: ${status.toUpperCase()} (${updated.method || 'Tunai'})`,
      },
    });

    return Response.json({ success: true, invoice: updated });
  } catch (error: any) {
    return Response.json({
      success: false,
      error: error.message || 'Terjadi kesalahan sistem.',
    }, { status: 200 });
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const { id } = await req.json();
    if (!id) {
      return Response.json({ error: 'ID Tagihan wajib diisi.' }, { status: 400 });
    }

    await prisma.invoice.delete({
      where: { id, tenantId: user.tenantId },
    });

    return Response.json({ success: true, message: 'Tagihan berhasil dihapus.' });
  } catch (error: any) {
    return Response.json({
      success: false,
      error: error.message || 'Terjadi kesalahan sistem.',
    }, { status: 200 });
  }
}
