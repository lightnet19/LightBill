import { NextRequest } from 'next/server';
import { requireAnyStaff, forbidden } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { readReceiptImage } from '@/lib/receipt-storage';

/**
 * Serve a stored payment-receipt image to staff who review payments or
 * handle live chat (the WhatsApp bot shares receipts in chat threads).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ key: string[] }> }
) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  if (!can(guard.user, Action.VERIFY_PAYMENTS) && !can(guard.user, Action.USE_LIVECHAT)) return forbidden();

  const { key } = await params;
  const image = readReceiptImage((key ?? []).join('/'));
  if (!image) return Response.json({ error: 'Not found' }, { status: 404 });

  return new Response(new Uint8Array(image), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
