import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { ticketPhotoResponse } from '@/lib/ticket-photo';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const guard = await requireStaff(req, Action.VIEW_TICKETS);
  if (!guard.ok) return guard.response;
  const { id, messageId } = await params;
  const message = await prisma.ticketMessage.findFirst({
    where: { id: messageId, ticketId: id, ticket: { tenantId: guard.user.tenantId } },
    select: { photoKey: true },
  });
  return ticketPhotoResponse(message?.photoKey);
}
