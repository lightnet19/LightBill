/**
 * An online order for one hotspot voucher, shared by the public buy page, the
 * WhatsApp bot and the bot simulator so every gateway works in all of them.
 * Payment settles the invoice; lib/payment/fulfillment.ts then issues the
 * voucher from the HOTSPOT_VOUCHER note.
 */
import { zoneOf } from '@/lib/tenant-zone';
import { randomUUID } from 'crypto';
import type { Package, Tenant } from '@prisma/client';
import prisma from '@/lib/prisma';
import { HOTSPOT_USER_PREFIX } from '@/lib/hotspot-customer';
import { generatePppoePassword } from '@/lib/pppoe-generator';
import { periodOf, zonedParts } from '@/lib/time';
import { recordGatewayOrder } from './orders';

const GATEWAY_TIMEOUT_MS = 15_000;
const SUPPORTED = ['midtrans', 'xendit', 'tripay', 'duitku', 'sumopod', 'simulator'];

export type HotspotOrder =
  | { ok: true; gateway: string; /** Order id, also the key to poll for the voucher. */ token: string; /** Absolute, or a path on this server. */ paymentUrl: string; invoiceId: string }
  | { ok: false; status: number; error: string };

const fail = (status: number, error: string): HotspotOrder => ({ ok: false, status, error });

/** The voucher page of an ISP; with an order id it waits for and shows that voucher. */
export const voucherPage = (origin: string, slug: string, orderId?: string): string =>
  `${origin}/hotspot/buy?tenant=${encodeURIComponent(slug)}${orderId ? `&token=${orderId}` : ''}`;

async function gatewayPost(url: string, key: string, body: unknown): Promise<Record<string, string> | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    });
    const data = await res.json();
    if (res.ok && !data.error_messages && !data.error_code) return data;
    console.error('[Hotspot Order] Gateway menolak:', data);
  } catch (err) {
    console.error('[Hotspot Order] Gateway tidak dapat dihubungi:', err);
  }
  return null;
}

export async function createHotspotOrder(input: {
  tenant: Tenant;
  pkg: Package;
  routerId: string;
  /** As buyerPhone (lib/phone-format.ts) writes it. */
  phone: string;
  /** Site to return to after paying (Xendit). */
  origin?: string;
}): Promise<HotspotOrder> {
  const { tenant, pkg, routerId, phone, origin } = input;
  const gateway = tenant.paymentGateway;

  // Everything that can be refused is refused before a record is created.
  if (gateway === 'none') return fail(400, 'Fitur pembayaran online tidak aktif.');
  if (!SUPPORTED.includes(gateway)) return fail(400, 'Metode pembayaran tidak valid.');
  if (gateway === 'midtrans' && !tenant.midtransServerKey) return fail(500, 'Config Midtrans Server Key tidak lengkap.');
  if (gateway === 'sumopod' && !tenant.sumopodApiKey) return fail(500, 'Config API Key SumoPod tidak lengkap.');
  if (gateway === 'xendit' && !tenant.xenditApiKey) return fail(500, 'Config API Key Xendit tidak lengkap.');

  const pppoeUser = `${HOTSPOT_USER_PREFIX}${phone.replace('+', '')}`;
  const customer = (await prisma.customer.findFirst({ where: { tenantId: tenant.id, pppoeUser } })) ??
    (await prisma.customer.create({
      data: {
        tenantId: tenant.id, routerId, packageId: pkg.id, name: `Pelanggan Hotspot (${phone})`,
        pppoeUser, pppoePass: generatePppoePassword(), status: 'active', phone,
      },
    }));

  // Random, unguessable: whoever holds it can read the voucher.
  const orderId = `HOT-${randomUUID()}`;
  const invoice = await prisma.invoice.create({
    data: {
      tenantId: tenant.id,
      customerId: customer.id,
      period: periodOf(zonedParts(new Date(), zoneOf(tenant))),
      amount: pkg.price,
      status: 'terbit',
      dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      notes: `HOTSPOT_VOUCHER:${pkg.id}:${phone}:${routerId}`,
      externalId: orderId,
    },
  });
  const name = `Voucher Hotspot ${pkg.name}`;

  if (gateway !== 'midtrans' && gateway !== 'xendit') {
    // The buyer picks a channel on the invoice page, which opens the transaction.
    return { ok: true, gateway, token: orderId, paymentUrl: `/invoice/${invoice.id}`, invoiceId: invoice.id };
  }

  let paymentUrl: string | undefined;
  let paymentToken: string | undefined;
  if (gateway === 'midtrans') {
    const host = tenant.midtransIsProduction ? 'app.midtrans.com' : 'app.sandbox.midtrans.com';
    const data = await gatewayPost(`https://${host}/snap/v1/transactions`, tenant.midtransServerKey!, {
      transaction_details: { order_id: orderId, gross_amount: invoice.amount },
      customer_details: { first_name: customer.name, phone },
      item_details: [{ id: invoice.id, price: invoice.amount, quantity: 1, name }],
    });
    paymentUrl = data?.redirect_url;
    paymentToken = data?.token;
  } else {
    const data = await gatewayPost('https://api.xendit.co/v2/invoices', tenant.xenditApiKey!, {
      external_id: orderId,
      amount: invoice.amount,
      description: name,
      customer: { given_names: customer.name, mobile_number: phone },
      ...(origin ? { success_redirect_url: voucherPage(origin, tenant.slug, orderId), failure_redirect_url: voucherPage(origin, tenant.slug) } : {}),
    });
    paymentUrl = data?.invoice_url;
    paymentToken = data?.id;
  }

  if (!paymentUrl) {
    // Nobody can pay it: do not leave an open bill behind.
    await prisma.invoice.delete({ where: { id: invoice.id } });
    return fail(502, `Gagal menghubungi server ${gateway === 'midtrans' ? 'Midtrans' : 'Xendit'}.`);
  }

  // The invoice page may replace the invoice's order id with a newer one.
  await recordGatewayOrder({ tenantId: tenant.id, gateway, externalRef: orderId, invoiceIds: [invoice.id], amount: invoice.amount });
  await prisma.invoice.update({ where: { id: invoice.id }, data: { paymentUrl, paymentToken } });
  return { ok: true, gateway, token: orderId, paymentUrl, invoiceId: invoice.id };
}
