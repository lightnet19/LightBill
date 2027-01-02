/**
 * Photos sent in a ticket (a damaged cable, the modem's lamps). Stored and
 * sanitised like payment receipts, in their own directory.
 */
import path from 'path';
import { NextRequest } from 'next/server';
import { MAX_RECEIPT_BYTES, ReceiptError, readImage, receiptStorageDir, saveImage } from '@/lib/receipt-storage';

const photoDir = () => process.env.TICKET_PHOTO_DIR || path.join(/*turbopackIgnore: true*/ receiptStorageDir(), '..', 'ticket-photos');

/** What a ticket reply holds: text, a photo, or both. */
export async function readReply(req: NextRequest): Promise<{ message: unknown; photo: Buffer | null }> {
  if (!req.headers.get('content-type')?.includes('multipart/form-data')) {
    const body = await req.json().catch(() => ({}));
    return { message: body?.message, photo: null };
  }
  const form = await req.formData();
  const file = form.get('photo');
  if (!(file instanceof File)) return { message: form.get('message') ?? '', photo: null };
  // Refused before it is read into memory.
  if (file.size > MAX_RECEIPT_BYTES) throw new ReceiptError('Ukuran gambar harus di bawah 5 MB.');
  return { message: form.get('message') ?? '', photo: Buffer.from(await file.arrayBuffer()) };
}

export const saveTicketPhoto = async (photo: Buffer) => (await saveImage(photo, photoDir())).key;

export function ticketPhotoResponse(key: string | null | undefined): Response {
  const image = key ? readImage(key, photoDir()) : null;
  if (!image) return Response.json({ error: 'Not found' }, { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
