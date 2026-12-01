import { createHash, timingSafeEqual } from 'crypto';

/** Constant-time string comparison (false when lengths differ). */
export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Midtrans notification signature: SHA512(order_id + status_code + gross_amount + server_key). */
export function midtransSignature(orderId: string, statusCode: string, grossAmount: string, serverKey: string): string {
  return createHash('sha512').update(orderId + statusCode + grossAmount + serverKey).digest('hex');
}

/** Parse a gateway amount ("150000.00", 150000) into whole rupiah, or null. */
export function parseAmount(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
