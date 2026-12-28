/**
 * Which invoices a payment order covers.
 *
 * An invoice only remembers its latest order (externalId), but a customer can
 * open checkout twice and pay the first link. Every order is therefore kept as
 * a PaymentTransaction listing its invoices, so a late payment is still found.
 */
import prisma from '@/lib/prisma';

export function parseInvoiceIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember an order created at a redirect gateway (Midtrans, Xendit, SumoPod). */
export async function recordGatewayOrder(order: {
  tenantId: string; gateway: 'midtrans' | 'xendit' | 'sumopod'; externalRef: string; invoiceIds: string[]; amount: number;
}) {
  await prisma.paymentTransaction.create({
    data: {
      tenantId: order.tenantId,
      gateway: order.gateway,
      externalRef: order.externalRef,
      invoiceId: order.invoiceIds[0],
      invoiceIds: JSON.stringify(order.invoiceIds),
      amount: order.amount,
      totalPaid: order.amount,
    },
  });
}

/** List all invoices on a transaction that pays several months at once. */
export async function setOrderInvoices(externalRef: string, invoiceIds: string[]) {
  await prisma.paymentTransaction.update({ where: { externalRef }, data: { invoiceIds: JSON.stringify(invoiceIds) } });
}
