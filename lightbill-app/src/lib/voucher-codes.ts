import { randomInt } from 'crypto';

export const VOUCHER_CHARSETS: Record<string, string> = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  upplow: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
  num: '1234567890',
  mix: '23456789abcdefghijkmnpqrstuvwxyz', // avoids ambiguous o, 0, l, 1, I
  mix1: '23456789ABCDEFGHJKLMNPQRSTUVWXYZ',
  mix2: '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ',
};

export interface VoucherOptions {
  qty: number;
  userLength: number;
  prefix: string;
  charType: string;
}

/**
 * Validate voucher batch options. Rejects values that would produce an
 * oversized batch, unsafe RouterOS user names, or a code space too small to
 * hold `qty` unique codes (which would make generation loop forever).
 */
export function validateVoucherOptions(
  input: { qty?: unknown; userLength?: unknown; prefix?: unknown; charType?: unknown },
  maxQty: number
): { ok: true; value: VoucherOptions } | { ok: false; error: string } {
  const qty = Number(input.qty);
  const userLength = Number(input.userLength ?? 6);
  const prefix = typeof input.prefix === 'string' ? input.prefix : '';
  const charType = typeof input.charType === 'string' && VOUCHER_CHARSETS[input.charType] ? input.charType : 'mix';

  if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) {
    return { ok: false, error: `Jumlah voucher harus bilangan bulat 1–${maxQty}.` };
  }
  if (!Number.isInteger(userLength) || userLength < 4 || userLength > 16) {
    return { ok: false, error: 'Panjang kode voucher harus 4–16 karakter.' };
  }
  if (!/^[A-Za-z0-9_-]{0,10}$/.test(prefix)) {
    return { ok: false, error: 'Prefix hanya boleh huruf, angka, "-" atau "_" (maks. 10).' };
  }
  const space = Math.pow(VOUCHER_CHARSETS[charType].length, userLength);
  if (space < qty * 100) {
    return { ok: false, error: 'Kombinasi kode terlalu sedikit untuk jumlah voucher ini. Perpanjang kode atau ganti jenis karakter.' };
  }
  return { ok: true, value: { qty, userLength, prefix, charType } };
}

/** Cryptographically random code from the given charset. */
export function randomVoucherString(length: number, charType: string): string {
  const chars = VOUCHER_CHARSETS[charType] || VOUCHER_CHARSETS.mix;
  let out = '';
  for (let i = 0; i < length; i++) out += chars[randomInt(chars.length)];
  return out;
}
