import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import sharp from 'sharp';

/**
 * Storage for payment-receipt images (transfer proofs from the customer
 * portal and the WhatsApp bot).
 *
 * Files live outside `public/` (RECEIPT_STORAGE_DIR, default
 * `<cwd>/storage/receipts`) and are served only through
 * /api/finance/receipts/<key> to staff allowed to see them. Uploads are
 * accepted only if their bytes are a JPEG, PNG or WebP image, and are
 * re-encoded to JPEG, which drops metadata (EXIF/GPS) and anything appended
 * to the image.
 */

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
/** "<yyyy>/<mm>/<uuid>.jpg" */
export const RECEIPT_KEY = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/;
export const RECEIPT_URL_PREFIX = '/api/finance/receipts/';

export class ReceiptError extends Error {}

export function receiptStorageDir(): string {
  return process.env.RECEIPT_STORAGE_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), 'storage', 'receipts');
}

export function detectImageType(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Validate, sanitize and store a receipt image.
 * Returns the URL to store on the record and the sanitized JPEG bytes
 * (use those for OCR).
 */
export async function saveReceiptImage(input: Buffer): Promise<{ url: string; key: string; jpeg: Buffer }> {
  const saved = await saveImage(input, receiptStorageDir());
  return { ...saved, url: RECEIPT_URL_PREFIX + saved.key };
}

/** The same checks and re-encoding for any private picture kept under `dir`. */
export async function saveImage(input: Buffer, dir: string): Promise<{ key: string; jpeg: Buffer }> {
  if (input.length === 0 || input.length > MAX_RECEIPT_BYTES) {
    throw new ReceiptError('Ukuran gambar harus di bawah 5 MB.');
  }
  if (!detectImageType(input)) {
    throw new ReceiptError('File harus berupa gambar JPG, PNG, atau WebP.');
  }
  let jpeg: Buffer;
  try {
    jpeg = await sharp(input, { limitInputPixels: MAX_PIXELS })
      .rotate() // apply EXIF orientation before metadata is dropped
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new ReceiptError('Gambar tidak dapat dibaca.');
  }

  const now = new Date();
  const key = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${randomUUID()}.jpg`;
  const target = path.join(/*turbopackIgnore: true*/ dir, key);
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ target, jpeg, { mode: 0o640 });
  return { key, jpeg };
}

/** Read a stored receipt by key; null if the key is invalid or missing. */
export const readReceiptImage = (key: string): Buffer | null => readImage(key, receiptStorageDir());

export function readImage(key: string, dir: string): Buffer | null {
  if (!RECEIPT_KEY.test(key)) return null;
  const file = path.join(/*turbopackIgnore: true*/ dir, key);
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ file);
  } catch {
    return null;
  }
}
