import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Time-based one-time passwords (RFC 6238, HMAC-SHA1, 6 digits, 30 s),
 * compatible with Google Authenticator, Authy, Microsoft Authenticator, etc.
 */
export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, base32-encoded. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function currentStep(now = Date.now()): number {
  return Math.floor(now / 1000 / TOTP_PERIOD);
}

/** HOTP value (RFC 4226) for a counter. */
export function hotp(secret: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP_DIGITS;
  return String(code).padStart(TOTP_DIGITS, '0');
}

/**
 * Check a code against the current step and one step either side (clock
 * drift). Returns the matching step, or null. Callers must reject steps at
 * or below the last accepted one so a code cannot be replayed.
 */
export function verifyTotp(secret: string, code: string, now = Date.now(), window = 1): number | null {
  const digits = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  const step = currentStep(now);
  const given = Buffer.from(digits);
  for (let d = -window; d <= window; d++) {
    const expected = Buffer.from(hotp(secret, step + d));
    if (timingSafeEqual(expected, given)) return step + d;
  }
  return null;
}

/** otpauth:// URI for authenticator apps (rendered as a QR code). */
export function otpauthUri(secret: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// --- Recovery codes -------------------------------------------------------

function recoveryPepper(): string {
  const secret = process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('NEXTAUTH_SECRET is required');
  return secret || 'dev-only-recovery-pepper';
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(staffId: string, code: string): string {
  return createHmac('sha256', recoveryPepper()).update(`${staffId}:${normalizeRecoveryCode(code)}`).digest('hex');
}

/** Ten single-use codes like "K7Q2-M9XD", returned in plain text once. */
export function generateRecoveryCodes(count = 10): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(8);
    const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

/** Remove a matching recovery code; returns the remaining hashes or null when none matched. */
export function consumeRecoveryCode(staffId: string, storedJson: string | null, code: string): string[] | null {
  let hashes: string[] = [];
  try { hashes = storedJson ? JSON.parse(storedJson) : []; } catch { return null; }
  const target = Buffer.from(hashRecoveryCode(staffId, code), 'hex');
  const idx = hashes.findIndex((h) => {
    const b = Buffer.from(h, 'hex');
    return b.length === target.length && timingSafeEqual(b, target);
  });
  if (idx === -1) return null;
  return hashes.filter((_, i) => i !== idx);
}
