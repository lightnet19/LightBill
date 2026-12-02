/**
 * One open live-chat conversation per customer, guaranteed by the database
 * (migration 0007): an open conversation carries openKey = "tenantId:customerId"
 * under a unique index, and resolving it clears the key. Two first messages at
 * once, even from different server processes, therefore end up in the same
 * conversation instead of opening two.
 *
 * No WhatsApp or chat-service imports here, so both can use it.
 */
import prisma from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prisma-errors';

export const openConversationKey = (tenantId: string, customerId: string) => `${tenantId}:${customerId}`;

/** Data that closes a conversation and frees its customer to open a new one. */
export const resolvedConversation = { status: 'resolved', openKey: null } as const;

/** The customer's open conversation, opened on the given channel if there is none. */
export async function findOrOpenConversation(tenantId: string, customerId: string, channel: string) {
  const openKey = openConversationKey(tenantId, customerId);
  const existing = await prisma.chatConversation.findUnique({ where: { openKey } });
  if (existing) return existing;
  try {
    return await prisma.chatConversation.create({
      data: { tenantId, customerId, channel, status: 'open', openKey },
    });
  } catch (err) {
    // Opened concurrently by another request or process: use that one.
    if (!isUniqueViolation(err)) throw err;
    return (await prisma.chatConversation.findUnique({ where: { openKey } }))!;
  }
}
