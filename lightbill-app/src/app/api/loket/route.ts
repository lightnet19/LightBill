import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { contains, phoneContains } from '@/lib/text-search';
import { codeInSearch, invoiceCode } from '@/lib/codes';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { isLanguage } from '@/lib/i18n';
import { PAYABLE_STATUSES, invoiceTotal, reactivationNote, settleInvoices } from '@/lib/payment/settle-invoice';
import { sendNotification } from '@/lib/notification-service';
import { COUNTER_METHODS, receiptBill, receiptMessage, takingsToday, type CounterCustomer, type CounterMethod, type Receipt } from '@/lib/counter';

const LIST_LIMIT = 30;
/** How long the cashier waits to hear whether the receipt went out. */
const SEND_WAIT_MS = 8000;

const payable: Prisma.InvoiceWhereInput = { status: { in: [...PAYABLE_STATUSES] } };

const ispLanguage = async (tenantId: string) => {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, language: true } });
  return { name: tenant.name, language: isLanguage(tenant.language) ? tenant.language : ('id' as const) };
};

/** Without ?q= the customers who owe something; with it, whoever matches, owing or not. */
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.COLLECT_PAYMENTS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const q = (req.nextUrl.searchParams.get('q') || '').trim();
    const and: Prisma.CustomerWhereInput[] = [subscriberWhere];
    if (q) {
      const code = codeInSearch(q);
      and.push({ OR: [
        { name: contains(q) },
        { pppoeUser: contains(q) },
        ...phoneContains(q, user.country),
        ...(code ? [{ invoices: { some: { id: { endsWith: code } } } }] : []),
      ] });
    } else {
      and.push({ invoices: { some: payable } });
    }

    const rows = await prisma.customer.findMany({
      where: { tenantId: user.tenantId, AND: and },
      select: {
        id: true, name: true, phone: true, pppoeUser: true, status: true,
        invoices: { where: payable, orderBy: { dueDate: 'asc' } },
      },
      orderBy: { name: 'asc' },
      take: LIST_LIMIT + 1,
    });

    const customers: CounterCustomer[] = rows.slice(0, LIST_LIMIT).map(({ invoices, ...c }) => ({
      ...c,
      bills: invoices.map((inv) => ({
        id: inv.id,
        code: invoiceCode(inv.id),
        period: inv.period,
        total: invoiceTotal(inv),
        dueDate: inv.dueDate.toISOString(),
        overdue: inv.status === 'jatuh_tempo' || inv.dueDate.getTime() < Date.now(),
      })),
      total: invoices.reduce((sum, inv) => sum + invoiceTotal(inv), 0),
    }));

    const { language } = await ispLanguage(user.tenantId);
    const asked = req.nextUrl.searchParams.get('lang');
    const today = await takingsToday(user, isLanguage(asked) ? asked : language);
    return Response.json({ customers, more: rows.length > LIST_LIMIT, today });
  } catch (error) {
    return serverError(error, 'api/loket', 'Gagal memuat data loket.');
  }
}

/** Take one customer's payment for one or more of their bills. */
export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.COLLECT_PAYMENTS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json().catch(() => null);
    const customerId = typeof body?.customerId === 'string' ? body.customerId : '';
    const ids: string[] = Array.isArray(body?.invoiceIds) ? [...new Set<string>(body.invoiceIds.filter((id: unknown) => typeof id === 'string'))] : [];
    const method = body?.method as CounterMethod;
    if (!customerId || ids.length === 0 || ids.length > 60) {
      return Response.json({ error: 'Pilih tagihan yang dibayar.' }, { status: 400 });
    }
    if (!COUNTER_METHODS.includes(method)) {
      return Response.json({ error: 'Metode pembayaran tidak valid.' }, { status: 400 });
    }

    const customer = await prisma.customer.findFirst({ where: { id: customerId, tenantId: user.tenantId }, select: { id: true, name: true } });
    if (!customer) return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });

    const invoices = await prisma.invoice.findMany({
      where: { id: { in: ids }, tenantId: user.tenantId, customerId: customer.id, ...payable },
      orderBy: { dueDate: 'asc' },
    });
    const stale = () => Response.json({ error: 'Tagihan berubah atau sudah dibayar. Periksa lagi sebelum menerima uang.' }, { status: 409 });
    if (invoices.length !== ids.length) return stale();
    const owed = invoices.reduce((sum, inv) => sum + invoiceTotal(inv), 0);
    // The cashier has told the customer an amount: never record another one.
    if (body.total !== owed) return stale();

    const received = body.received === undefined || body.received === null ? owed : Number(body.received);
    if (method === 'tunai' && (!Number.isSafeInteger(received) || received < owed)) {
      return Response.json({ error: 'Uang yang diterima kurang dari tagihan.' }, { status: 400 });
    }

    const result = await settleInvoices({
      tenantId: user.tenantId,
      invoiceIds: ids,
      source: 'manual',
      method,
      notes: 'Dibayar di loket',
      actor: { staffId: user.id, label: user.name },
    });
    if (result.settledIds.length === 0) return stale();

    const isp = await ispLanguage(user.tenantId);
    const settled = invoices.filter((inv) => result.settledIds.includes(inv.id));
    const paid = await prisma.invoice.findFirst({ where: { id: settled[0].id, tenantId: user.tenantId }, select: { paidDate: true } });
    const receiptIn = (lang: typeof isp.language): Receipt => ({
      customer: customer.name,
      bills: settled.map((inv) => receiptBill(inv, user.currency, lang)),
      total: settled.reduce((sum, inv) => sum + invoiceTotal(inv), 0),
      method,
      paidAt: (paid?.paidDate ?? new Date()).toISOString(),
      cashier: user.name,
    });
    const receipt = receiptIn(isLanguage(body.lang) ? body.lang : isp.language);

    const note = reactivationNote(result.reactivation[customer.id], isp.language);
    const message = receiptMessage({ ...isp, currency: user.currency, timezone: user.timezone }, receiptIn(isp.language), note);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sent = await Promise.race([
      sendNotification(customer.id, message).then((r) => (r.success ? r.channelUsed : 'none'), () => 'none' as const),
      new Promise<'pending'>((resolve) => { timer = setTimeout(() => resolve('pending'), SEND_WAIT_MS); }),
    ]);
    clearTimeout(timer);

    return Response.json({
      success: true,
      receipt,
      change: method === 'tunai' ? received - receipt.total : 0,
      received: method === 'tunai' ? received : receipt.total,
      /** Bills someone else settled while this one was being taken. */
      alreadyPaid: result.alreadyPaidIds.length,
      sent,
      reactivation: result.reactivation[customer.id] ?? null,
    });
  } catch (error) {
    return serverError(error, 'api/loket', 'Gagal mencatat pembayaran.');
  }
}
