import { formatMoney } from '@/lib/money';
import { cutOffOverdue, isolateOnRouter } from '@/lib/isolir-overdue';
import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { contains, phoneContains } from '@/lib/text-search';
import { codeInSearch } from '@/lib/codes';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { PAYABLE_STATUSES, reactivateIfClear, settleInvoices } from '@/lib/payment/settle-invoice';
import { serverError } from '@/lib/http';
import { createMonthlyInvoice } from '@/lib/monthly-invoice';
import { buildInvoiceBreakdown, EXTRA_BILL_NOTE, notExtraBill } from '@/lib/billing';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { parseDeadline } from '@/lib/time';
import { applyAccumulatedReferralDiscounts, discountedInvoiceData } from '@/lib/referral-service';
import { mayCancelPayment } from '@/lib/payment/may-cancel';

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
    const code = codeInSearch(search);
    where.OR = [
      { customer: { OR: [
        { name: contains(search) },
        { pppoeUser: contains(search) },
        ...phoneContains(search, user.country),
      ] } },
      ...(code ? [{ id: { endsWith: code } }] : []), // the number printed on the bill
    ];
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

    const { adminCancelPayment } = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { adminCancelPayment: true } });
    const cancellable = mayCancelPayment(user, adminCancelPayment);
    return Response.json(invoices.map((inv) => ({ ...inv, cancellable: cancellable && inv.status === 'lunas' && !!inv.paidAmount })));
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
      const { dueDate, enableProrata, enableTax } = body;
      const period = String(body.period ?? '').trim();
      if (!period || !dueDate) {
        return Response.json({ error: 'Periode dan Tanggal Jatuh Tempo wajib diisi.' }, { status: 400 });
      }
      // A mistyped period ("2027-1") would bill everyone, and again once corrected.
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
        return Response.json({ error: 'Periode harus berformat YYYY-MM.' }, { status: 400 });
      }

      const parsedDueDate = parseDeadline(dueDate, user.timezone);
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
        timezone: user.timezone,
        enableProrata: enableProrata === true,
        enableTax: isTaxEnabled,
        taxRate: tenant.ppnRate,
        taxType: tenant.ppnType as 'inclusive' | 'exclusive',
        enableAdminFee: tenant.enableAdminFee,
        adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
        adminFeeValue: tenant.adminFeeValue
      };

      for (const cust of customers) {
        // Days of a temporary stop are not billed (lib/monthly-invoice.ts)
        if (await createMonthlyInvoice(cust, period, parsedDueDate, cust.activatedAt || cust.installDate, options)) generatedCount++;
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
              package: true,
            },
          },
        },
      });

      let isolatedCount = 0;

      for (const inv of overdueInvoices) {
        const customer = inv.customer;

        // Marks the bill; true only for the customer's first overdue one, so the router is told once.
        if (!(await cutOffOverdue(inv.id, customer.id, now))) continue;
        await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_isolir', detail: `Mengisolir ${customer.name}: tagihan jatuh tempo` } });
        const push = await isolateOnRouter(customer.id);
        if (!push.ok) {
          console.warn(`[Auto-Isolir] Gagal mengisolir di MikroTik untuk ${customer.name}: ${push.error}`);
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
    const { customerId, period, amount, dueDate, status, enableProrata, enableTax, kind } = body;
    if (!customerId || !period || !amount || !dueDate) {
      return Response.json({ error: 'Data tagihan tidak lengkap.' }, { status: 400 });
    }

    const parsedAmount = Number(amount);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      return Response.json({ error: 'Nominal tagihan harus bilangan bulat lebih dari 0.' }, { status: 400 });
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) {
      return Response.json({ error: 'Periode harus berformat YYYY-MM.' }, { status: 400 });
    }
    // "Lunas" is a payment: it needs VERIFY_PAYMENTS and goes through
    // settleInvoices below, so it is dated, recorded and reactivates.
    const markPaid = status === 'lunas';
    if (markPaid && !can(user, Action.VERIFY_PAYMENTS)) {
      return Response.json({ error: 'Anda tidak berwenang mencatat pembayaran.' }, { status: 403 });
    }
    if (status && !markPaid && !EDITABLE_STATUSES.includes(status)) {
      return Response.json({ error: 'Status tagihan tidak valid.' }, { status: 400 });
    }

    const parsedDueDate = parseDeadline(dueDate, user.timezone);
    if (!parsedDueDate) {
      return Response.json({ error: 'Tanggal jatuh tempo tidak valid.' }, { status: 400 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId }
    });
    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    // "bulanan" is the month's subscription bill, "tambahan" comes on top of it.
    // Without a kind the bill counts as the month's, but is not unique.
    if (kind !== undefined && kind !== 'bulanan' && kind !== 'tambahan') {
      return Response.json({ error: 'Jenis tagihan tidak valid.' }, { status: 400 });
    }
    const extra = kind === 'tambahan';
    if (kind === 'bulanan' && await prisma.invoice.findFirst({ where: { customerId, period, ...notExtraBill }, select: { id: true } })) {
      return Response.json({ error: `${customer.name} sudah punya tagihan bulanan untuk periode ${period}. Pilih jenis "Tambahan" bila ini tagihan lain.` }, { status: 409 });
    }

    const isTaxEnabled = enableTax !== undefined ? enableTax : tenant.enablePPN;
    const breakdown = buildInvoiceBreakdown(
      parsedAmount,
      customer.activatedAt || customer.installDate,
      period,
      {
        timezone: user.timezone,
        enableProrata: enableProrata === true && !extra,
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
          periodKey: kind === 'bulanan' ? period : null,
          amount: parsedAmount,
          baseAmount: breakdown.baseAmount,
          taxRate: breakdown.taxRate,
          taxAmount: breakdown.taxAmount,
          taxType: breakdown.taxType,
          adminFee: breakdown.adminFee,
          totalAmount: breakdown.totalAmount,
          prorataFactor: breakdown.prorataFactor,
          prorataNote: extra ? EXTRA_BILL_NOTE : breakdown.prorataNote,
          status: markPaid ? 'terbit' : status || 'draft',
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

    if (markPaid && invoice) {
      await settleInvoices({
        tenantId: user.tenantId,
        invoiceIds: [invoice.id],
        source: 'manual',
        method: 'tunai',
        notes: 'Dicatat lunas saat tagihan dibuat',
        actor: { staffId: user.id, label: user.name },
      });
      invoice = await prisma.invoice.findUnique({ where: { id: invoice.id }, include: { customer: { select: { name: true } } } });
    }

    return Response.json({ success: true, invoice });
  } catch (error) {
    return serverError(error, 'api/invoices', 'Terjadi kesalahan sistem.');
  }
}

/** A bill of the kind that isolates its customer. */
const isOverdue = (inv: { status: string; dueDate: Date }) =>
  inv.status === 'jatuh_tempo' || (inv.status === 'terbit' && inv.dueDate < new Date());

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
      // Conditional: a payment arriving right now is not undone.
      const changed = await prisma.invoice.updateMany({ where: { id: invoice.id, status: { not: 'lunas' } }, data: { status } });
      if (changed.count === 0) {
        return Response.json({ success: false, error: 'Tagihan ini baru saja dibayar. Statusnya tidak diubah.' }, { status: 409 });
      }
      // Withdrawn: a customer isolated for this bill alone owes nothing now.
      if (isOverdue(invoice) && !PAYABLE_STATUSES.includes(status)) await reactivateIfClear(invoice.customerId);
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

    const invoice = await prisma.invoice.findFirst({
      where: { id: String(id), tenantId: user.tenantId },
      select: { id: true, customerId: true, period: true, amount: true, totalAmount: true, status: true, dueDate: true, customer: { select: { name: true } } },
    });
    if (!invoice) return Response.json({ error: 'Tagihan tidak ditemukan.' }, { status: 404 });
    const paid = Response.json({ error: 'Tagihan lunas tidak dapat dihapus: itu catatan uang yang sudah diterima.' }, { status: 409 });
    if (invoice.status === 'lunas') return paid;

    // Deleting the bill deletes its payment orders too. A customer who then
    // pays the open one would have paid without a trace.
    const day = 24 * 60 * 60 * 1000;
    const open = await prisma.paymentTransaction.findFirst({
      where: {
        invoiceId: invoice.id, status: 'pending',
        OR: [{ expiredAt: { gt: new Date() } }, { expiredAt: null, createdAt: { gt: new Date(Date.now() - day) } }],
      },
      select: { id: true },
    });
    if (open) {
      return Response.json({ error: 'Pelanggan sedang membuka pembayaran online untuk tagihan ini dan masih bisa membayarnya. Hapus lagi setelah pembayarannya kedaluwarsa (paling lama sekitar 24 jam).' }, { status: 409 });
    }

    const stillPaid = new Error('paid meanwhile');
    try {
      await prisma.$transaction(async (tx) => {
        // Referral credit used on it goes back to the customer. Before the
        // delete, which clears the link to the invoice.
        await tx.referralReward.updateMany({
          where: { tenantId: user.tenantId, invoiceId: invoice.id, status: 'REDEEMED' },
          data: { status: 'REWARDED', invoiceId: null },
        });
        // Conditional: a payment arriving right now keeps the bill.
        const gone = await tx.invoice.deleteMany({ where: { id: invoice.id, tenantId: user.tenantId, status: { not: 'lunas' } } });
        if (gone.count === 0) throw stillPaid;
        await tx.activityLog.create({
          data: { tenantId: user.tenantId, staffId: user.id, action: 'invoice_delete', detail: `Menghapus tagihan ${invoice.period} ${invoice.customer.name} (${formatMoney(invoice.totalAmount ?? invoice.amount, user.currency)})` },
        });
      });
    } catch (err) {
      if (err === stillPaid) return paid;
      throw err;
    }

    if (isOverdue(invoice)) await reactivateIfClear(invoice.customerId);
    return Response.json({ success: true, message: 'Tagihan berhasil dihapus.' });
  } catch (error) {
    return serverError(error, 'api/invoices', 'Terjadi kesalahan sistem.');
  }
}
