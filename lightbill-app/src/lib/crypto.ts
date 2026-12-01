import crypto from 'crypto';

/**
 * AES-256-GCM encryption for credentials stored in the database.
 *
 * Format: "<iv hex>:<auth tag hex>:<ciphertext hex>". Values that do not
 * have this shape are treated as legacy plaintext and returned unchanged
 * (see scripts/encrypt-router-passwords.ts and scripts/reencrypt.ts).
 *
 * Keys come from ENCRYPTION_KEY; ENCRYPTION_KEY_PREVIOUS is also tried when
 * decrypting, so the key can be rotated (then run scripts/reencrypt.ts).
 * A value that looks encrypted but cannot be decrypted with either key
 * raises DecryptionError: returning the ciphertext as if it were the
 * password (the old behaviour) hid key mistakes and sent garbage to devices.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 12 bytes for GCM
const ENCRYPTED = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;
const DEV_FALLBACK_KEY = 'light.bill-dev-only-encryption-key';

export class DecryptionError extends Error {
  constructor() {
    super('Data terenkripsi tidak dapat dibuka dengan ENCRYPTION_KEY saat ini (kunci berubah atau data rusak).');
  }
}

const derive = (secret: string) => crypto.createHash('sha256').update(secret).digest();

function currentKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[Light.Bill FATAL] ENCRYPTION_KEY tidak di-set.');
    }
    return derive(DEV_FALLBACK_KEY);
  }
  return derive(secret);
}

function candidateKeys(): Buffer[] {
  const keys = [currentKey()];
  if (process.env.ENCRYPTION_KEY_PREVIOUS) keys.push(derive(process.env.ENCRYPTION_KEY_PREVIOUS));
  return keys;
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && ENCRYPTED.test(value);
}

export function encrypt(text: string): string {
  if (!text) return '';
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, currentKey(), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

export function decrypt(cipherText: string): string {
  if (!cipherText) return '';
  if (!ENCRYPTED.test(cipherText)) return cipherText; // legacy plaintext

  const [ivHex, authTagHex, encryptedHex] = cipherText.split(':');
  for (const key of candidateKeys()) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
      return decipher.update(Buffer.from(encryptedHex, 'hex'), undefined, 'utf8') + decipher.final('utf8');
    } catch {
      // try the next key
    }
  }
  throw new DecryptionError();
}

/** decrypt() for display paths: null instead of throwing. */
export function decryptOrNull(cipherText: string | null | undefined): string | null {
  if (!cipherText) return null;
  try {
    return decrypt(cipherText);
  } catch {
    return null;
  }
}
