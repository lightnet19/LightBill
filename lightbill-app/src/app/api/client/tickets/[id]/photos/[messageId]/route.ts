import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { ticketPhotoResponse } from '@/lib/ticket-photo';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();
  const { id, messageId } = await params;
  const message = await prisma.ticketMessage.findFirst({
    where: { id: messageId, ticketId: id, ticket: { tenantId: client.tenantId, customerId: client.id } },
    select: { photoKey: true },
  });
  return ticketPhotoResponse(message?.photoKey);
}
