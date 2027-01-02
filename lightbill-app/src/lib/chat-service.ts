import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import { alertChatWaiting } from '@/lib/staff-alerts';
import { menuReply } from '@/lib/bot-menu';
import { findOrOpenConversation, heldByStaff, resolvedConversation } from '@/lib/chat-conversation';

/** contentType of a remark that only staff may see. */
export const STAFF_NOTE = 'staff_note';

/** Sends a live-chat reply to a WhatsApp customer through whichever gateway the ISP uses. */
export async function forwardToWhatsApp(tenantId: string, phone: string, text: string): Promise<boolean> {
  try {
    return await sendWhatsAppMessage(tenantId, phone, text);
  } catch (err) {
    console.error('Error sending WhatsApp message in live chat forward:', err);
    return false;
  }
}

export async function getOrCreateConversation(tenantId: string, customerId: string, channel: string = 'web') {
  const conversation = await findOrOpenConversation(tenantId, customerId, channel);
  // If channel changed, update it
  return prisma.chatConversation.update({
    where: { id: conversation.id },
    data: conversation.channel !== channel ? { channel } : {},
    // Named fields only: the full rows hold password hashes and 2FA secrets.
    include: {
      customer: { select: { id: true, name: true, phone: true, status: true, pppoeUser: true } },
      staff: { select: { id: true, name: true, role: true } },
    },
  });
}

export async function sendMessage(
  conversationId: string,
  senderType: 'customer' | 'staff' | 'bot' | 'system',
  senderId: string | null,
  content: string,
  contentType: string = 'text',
  metadata?: string
) {
  const conversation = await prisma.chatConversation.findUnique({
    where: { id: conversationId },
    include: { customer: true }
  });

  if (!conversation) throw new Error("Conversation not found");

  let senderName: string = senderType;
  if (senderType === 'staff' && senderId) {
    const staff = await prisma.staff.findUnique({ where: { id: senderId } });
    senderName = staff?.name || 'Staff';
  } else if (senderType === 'customer') {
    senderName = conversation.customer.name;
  }

  const message = await prisma.chatMessage.create({
    data: {
      conversationId,
      senderType,
      senderId,
      senderName,
      content,
      contentType,
      metadata,
    }
  });

  const updateData: Prisma.ChatConversationUpdateInput = {
    lastMessageAt: new Date(),
  };

  if (senderType === 'customer') {
    updateData.unreadByStaff = { increment: 1 };
  } else if (senderType === 'staff' || senderType === 'bot') {
    updateData.unreadByCustomer = { increment: 1 };
    if (senderType === 'staff') Object.assign(updateData, heldByStaff());
  }

  await prisma.chatConversation.update({
    where: { id: conversationId },
    data: updateData
  });

  // Forward staff replies to WhatsApp if the channel is whatsapp
  if (senderType === 'staff' && conversation.channel === 'whatsapp' && conversation.customer.phone) {
    forwardToWhatsApp(conversation.tenantId, conversation.customer.phone, content).then((sent) => {
      // Shown to staff only (see the portal's chat route): they would wait for
      // an answer to a message the customer never got.
      if (!sent) return prisma.chatMessage.create({
        data: { conversationId, senderType: 'system', senderName: 'system', contentType: STAFF_NOTE, content: 'Balasan terakhir TIDAK terkirim ke WhatsApp pelanggan. Periksa koneksi WhatsApp, lalu kirim ulang.' },
      });
    }).catch(err => {
      console.error("Failed to forward live chat reply to WhatsApp:", err);
    });
  }

  return message;
}

export async function markAsRead(conversationId: string, readerType: 'staff' | 'customer') {
  const updateData: Prisma.ChatConversationUpdateInput = {};
  if (readerType === 'staff') {
    updateData.unreadByStaff = 0;
  } else {
    updateData.unreadByCustomer = 0;
  }

  await prisma.chatConversation.update({
    where: { id: conversationId },
    data: updateData
  });

  await prisma.chatMessage.updateMany({
    where: {
      conversationId,
      senderType: readerType === 'staff' ? 'customer' : { in: ['staff', 'bot'] },
      isRead: false
    },
    data: { isRead: true }
  });
}

export async function getUnreadCountForStaff(tenantId: string): Promise<number> {
  const result = await prisma.chatConversation.aggregate({
    where: {
      tenantId,
      status: 'open',
    },
    _sum: {
      unreadByStaff: true
    }
  });
  return result._sum.unreadByStaff || 0;
}

export async function closeConversation(conversationId: string, staffId: string) {
  return await prisma.chatConversation.update({
    where: { id: conversationId },
    data: {
      ...resolvedConversation,
      assignedTo: staffId,
    }
  });
}

export async function handleWebBotReply(
  tenantId: string,
  customerId: string,
  conversationId: string,
  incomingText: string
) {
  const matchedCust = await prisma.customer.findUnique({
    where: { id: customerId },
    include: { package: true }
  });

  if (!matchedCust || matchedCust.tenantId !== tenantId) return;

  const reply = await menuReply({
    customer: matchedCust,
    text: incomingText,
    channel: 'web',
    toStaff: async () => {
      await prisma.chatConversation.update({ where: { id: conversationId }, data: heldByStaff() });
      void alertChatWaiting(conversationId, incomingText);
    },
    progress: (line) => sendMessage(conversationId, 'bot', null, line),
    log: (line) => console.error(line),
  });

  await sendMessage(conversationId, 'bot', null, reply);
}
