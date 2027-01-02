import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { mayCancelPayment } from '@/lib/payment/may-cancel';
import { CancelError, cancelPayment } from '@/lib/payment/cancel-payment';

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  try {
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { adminCancelPayment: true } });
    if (!mayCancelPayment(user, tenant.adminCancelPayment)) {
      return Response.json({ error: 'Hanya owner yang boleh membatalkan pembayaran.' }, { status: 403 });
    }
    const body = await req.json().catch(() => null);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (reason.length < 5) return Response.json({ error: 'Tulis alasan pembatalan (paling sedikit 5 huruf).' }, { status: 400 });

    const { partnerDebit } = await cancelPayment({ tenantId: user.tenantId, invoiceId: String(body.id ?? ''), staffId: user.id, reason });
    return Response.json({ success: true, partnerDebit });
  } catch (error) {
    if (error instanceof CancelError) return Response.json({ error: error.message }, { status: error.status });
    return serverError(error, 'api/invoices/cancel-payment');
  }
}
