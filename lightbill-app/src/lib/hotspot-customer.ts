/**
 * Voucher buyers are stored as customers named "hotspot-<phone>" so that a
 * voucher has an invoice to be paid. They are not subscribers: no monthly
 * bill, no isolation, no arrears reminder.
 */
import type { Prisma } from '@prisma/client';

export const HOTSPOT_USER_PREFIX = 'hotspot-';

/** Subscribers only. (A bare NOT would also drop customers without a PPPoE user.) */
export const subscriberWhere: Prisma.CustomerWhereInput = {
  OR: [{ pppoeUser: null }, { NOT: { pppoeUser: { startsWith: HOTSPOT_USER_PREFIX } } }],
};

/** Every invoice except voucher orders, which are often abandoned unpaid. */
export const notVoucherOrderWhere: Prisma.InvoiceWhereInput = {
  OR: [{ notes: null }, { NOT: { notes: { startsWith: 'HOTSPOT_VOUCHER:' } } }],
};
