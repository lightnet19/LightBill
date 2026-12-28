/**
 * SumoPod Managed Payment (QRIS only). Its API has a single call, "create a
 * payment": there is no status check, so the signed webhook is the only proof
 * of payment. https://docs.sumopod.com/api/managed-payment
 */
import crypto from 'crypto';
import { recordGatewayOrder } from './orders';
import { safeEqual } from './verify';

const TIMEOUT_MS = 15_000;

export interface SumopodConfig {
  apiKey: string;
  isProduction: boolean;
}

/**
 * Creates a payment link for some invoices and remembers the order, so the
 * webhook can find them. The link lives at most 24 hours, so it is not stored
 * on the invoice: customers are always sent to our invoice page instead.
 * Returns null when SumoPod cannot be reached or refuses.
 */
export async function createSumopodPayment(params: {
  config: SumopodConfig;
  tenantId: string;
  orderId: string;
  invoiceIds: string[];
  amount: number;
  returnUrl: string;
  cancelUrl: string;
}): Promise<{ paymentUrl: string } | null> {
  const { config, tenantId, orderId, invoiceIds, amount } = params;
  const base = config.isProduction ? 'https://api-pay.sumopod.com' : 'https://api-pay-sandbox.sumopod.com';

  let paymentUrl: unknown;
  try {
    const res = await fetch(`${base}/api/v1/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': config.apiKey },
      body: JSON.stringify({
        order_id: orderId,
        amount: Math.round(amount),
        currency: 'IDR',
        payment_method_type_code: 'QRIS',
        success_return_url: params.returnUrl,
        cancel_return_url: params.cancelUrl,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) paymentUrl = data?.payment_link_url;
    if (typeof paymentUrl !== 'string') console.error('[SumoPod] Pembayaran ditolak:', res.status, data);
  } catch (err) {
    console.error('[SumoPod] Server tidak dapat dihubungi:', err);
  }
  if (typeof paymentUrl !== 'string') return null;

  await recordGatewayOrder({ tenantId, gateway: 'sumopod', externalRef: orderId, invoiceIds, amount });
  return { paymentUrl };
}

/**
 * Svix-style signature: HMAC-SHA256 of "id.timestamp.body" with the base64 key
 * behind "whsec_". The header may hold several "v1,<signature>" values while a
 * secret is being rotated.
 *
 * The timestamp's age is deliberately not limited: SumoPod's dashboard can
 * resend a failed notification later, and a replay changes nothing because an
 * order is only settled once.
 */
export function verifySumopodSignature(secret: string, headers: Headers, rawBody: string): boolean {
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const signatures = headers.get('svix-signature');
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  if (!id || !timestamp || !signatures || key.length === 0) return false;
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  return signatures.split(' ').some((part) => {
    const [version, signature] = part.split(',');
    return version === 'v1' && !!signature && safeEqual(signature, expected);
  });
}
