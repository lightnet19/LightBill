import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { settleInvoices } from '@/lib/payment/settle-invoice';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { serverError } from '@/lib/http';
import { getRouterClient } from '@/lib/mikrotik';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { parseDeadline } from '@/lib/time';
import { applyAccumulatedReferralDiscounts, discountedInvoiceData } from '@/lib/referral-service';
import { errorMessage } from '@/lib/errors';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const status = req.nextUrl.searchParams.get('status') || '';
  const period = req.nextUrl.searchParams.get('period') || '';
  const search = req.nextUrl.searchParams.get('search') || '';

  const where: Prisma.InvoiceWhereInput = { tenantId: user.tenantId };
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
  } catch (error) {
    return serverError(error, 'api/invoices', 'Gagal mengambil data invoice.');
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

      const parsedDueDate = parseDeadline(dueDate);
      if (!parsedDueDate) {
        return Response.json({ error: 'Tanggal jatuh tempo tidak valid.' }, { status: 400 });
      }

      // Fetch all active or isolir customers
      const customers = await prisma.customer.findMany({
        where: {
          tenantId: user.tenantId,
          status: { in: ['active', 'isolir'] },
          ...subscriberWhere,
        },
        include: {
          package: true,
        },
      });

      let generatedCount = 0;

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

          try {
          await prisma.$transaction(async (tx) => {
            const newInvoice = await tx.invoice.create({
              data: {
                tenantId: user.tenantId,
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
                data: discountedInvoiceData(refResult),
              });
            }
          });
          } catch (err) {
            if (isUniqueViolation(err)) continue; // generated concurrently
            throw err;
          }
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
        } catch (err) {
          console.warn(`[Auto-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${errorMessage(err)}`);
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

    const parsedDueDate = parseDeadline(dueDate);
    if (!parsedDueDate) {
      return Response.json({ error: 'Tanggal jatuh tempo tidak valid.' }, { status: 400 });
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

    // Assigned inside the transaction callback; `as` keeps TypeScript from narrowing it to null.
    let invoice = null as Prisma.InvoiceGetPayload<{ include: { customer: { select: { name: true } } } }> | null;
    await prisma.$transaction(async (tx) => {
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
          dueDate: parsedDueDate,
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
          data: discountedInvoiceData(refResult, newInvoice.status),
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
  } catch (error) {
    return serverError(error, 'api/invoices', 'Terjadi kesalahan sistem.');
  }
}

// Statuses staff may set directly. "lunas" goes through settleInvoices.
const EDITABLE_STATUSES = ['draft', 'terbit', 'jatuh_tempo', 'isolir'];

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const { id, status, method, notes } = body;

    if (!id || !status) {
      return Response.json({ success: false, error: 'ID Tagihan dan Status wajib ditentukan.' }, { status: 400 });
    }

    const invoice = await prisma.invoice.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { customer: { select: { name: true } } },
    });
    if (!invoice) {
      return Response.json({ success: false, error: 'Tagihan tidak ditemukan.' }, { status: 404 });
    }

    if (status === 'lunas') {
      // Recording a payment requires VERIFY_PAYMENTS.
      if (!can(user, Action.VERIFY_PAYMENTS)) {
        return Response.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      const result = await settleInvoices({
        tenantId: user.tenantId,
        invoiceIds: [invoice.id],
        source: 'manual',
        method: method || 'tunai',
        notes: notes || 'Pembayaran diterima',
        actor: { staffId: user.id, label: user.name },
      });
      if (result.settledIds.length === 0) {
        return Response.json({ success: false, error: 'Tagihan sudah lunas.' }, { status: 409 });
      }
    } else {
      if (!EDITABLE_STATUSES.includes(status)) {
        return Response.json({ success: false, error: 'Status tagihan tidak valid.' }, { status: 400 });
      }
      if (invoice.status === 'lunas') {
        return Response.json({ success: false, error: 'Tagihan yang sudah lunas tidak dapat diubah statusnya.' }, { status: 409 });
      }
      await prisma.invoice.update({ where: { id: invoice.id }, data: { status } });
      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'invoice_status_update',
          detail: `Mengubah status tagihan ${invoice.id} (${invoice.customer.name}) menjadi ${status.toUpperCase()}`,
        },
      });
    }

    const updated = await prisma.invoice.findUnique({
      where: { id: invoice.id },
      include: { customer: { select: { name: true } } },
    });
    return Response.json({ success: true, invoice: updated });
  } catch (error) {
    console.error('[Invoice PUT Error]', error);
    return Response.json({ success: false, error: 'Terjadi kesalahan sistem.' }, { status: 500 });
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

    await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({ where: { id, tenantId: user.tenantId }, select: { status: true } });
      // Referral credit used on an unpaid invoice goes back to the customer;
      // otherwise deleting the invoice would silently consume it.
      if (invoice && invoice.status !== 'lunas') {
        await tx.referralReward.updateMany({
          where: { tenantId: user.tenantId, invoiceId: id, status: 'REDEEMED' },
          data: { status: 'REWARDED', invoiceId: null },
        });
      }
      await tx.invoice.delete({ where: { id, tenantId: user.tenantId } });
    });

    return Response.json({ success: true, message: 'Tagihan berhasil dihapus.' });
  } catch (error) {
    return serverError(error, 'api/invoices', 'Terjadi kesalahan sistem.');
  }
}
