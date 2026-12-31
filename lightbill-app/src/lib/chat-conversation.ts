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
import { say, type Language } from '@/lib/i18n';
import { isUniqueViolation } from '@/lib/prisma-errors';

export const openConversationKey = (tenantId: string, customerId: string) => `${tenantId}:${customerId}`;

/** Data that closes a conversation and frees its customer to open a new one. */
export const resolvedConversation = { status: 'resolved', openKey: null } as const;

/** Data that gives a conversation to staff: the bot is quiet from now on. */
export const heldByStaff = () => ({ subject: 'livechat', staffActiveAt: new Date() });

/** What the customer reads when the bot takes a conversation back. */
export const botResumed = (lang: Language) => say(lang,
  'Percakapan ini dilanjutkan oleh asisten otomatis kami. Ketik *chat* kapan saja bila ingin dibalas staf.',
  'Our automatic assistant is taking over this conversation. Type *chat* at any time if you want a reply from our staff.');

/**
 * Who answers a new customer message. Staff keep a conversation until they
 * close it, or until the ISP's number of minutes has passed since their last
 * reply: then it goes back to the bot ('resumed'), so that a customer is not
 * left without any answer.
 */
export async function whoAnswers(c: { id: string; tenantId: string; subject: string | null; staffActiveAt: Date | null }): Promise<'staff' | 'bot' | 'resumed'> {
  if (c.subject !== 'livechat') return 'bot';
  const tenant = await prisma.tenant.findUnique({ where: { id: c.tenantId }, select: { staffHoldMinutes: true } });
  const minutes = tenant?.staffHoldMinutes ?? 60;
  const since = c.staffActiveAt?.getTime() ?? 0;
  if (minutes === 0 || Date.now() - since < minutes * 60_000) return 'staff';
  // Only if staff did not reply in the meantime.
  const { count } = await prisma.chatConversation.updateMany({
    where: { id: c.id, subject: 'livechat', staffActiveAt: c.staffActiveAt },
    data: { subject: null, staffActiveAt: null },
  });
  return count > 0 ? 'resumed' : 'staff';
}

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
