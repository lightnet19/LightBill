import { tenantLocale } from '@/lib/tenant-zone';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { getOrCreateConversation, sendMessage, markAsRead, handleWebBotReply, STAFF_NOTE } from '@/lib/chat-service';
import prisma from '@/lib/prisma';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { botResumed, resolvedConversation, whoAnswers } from '@/lib/chat-conversation';
import { alertChatWaiting } from '@/lib/staff-alerts';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    // The portal polls this even with the chat closed, so looking changes
    // nothing: no new conversation, no channel switch away from WhatsApp.
    // Once closed (by staff, or with !menu) it stays readable until a new one
    // starts: the last answer is often written just before closing.
    const fullConversation = await prisma.chatConversation.findFirst({
      where: { tenantId: client.tenantId, customerId: client.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        messages: {
          where: { contentType: { not: STAFF_NOTE } },
          orderBy: {
            createdAt: 'asc',
          }
        }
      }
    });

    // `read=1` is sent while the chat window is open
    if (fullConversation && req.nextUrl.searchParams.get('read') === '1') {
      await markAsRead(fullConversation.id, 'customer');
    }

    return NextResponse.json({ success: true, conversation: fullConversation ?? { messages: [], unreadByCustomer: 0 } });
  } catch (err) {
    console.error('Error fetching client conversation:', err);
    return NextResponse.json({ error: 'Gagal memuat percakapan.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  // Each message is stored and may trigger a bot reply.
  const limit = await rateLimit(`client-chat:${client.id}`, 20, 60_000);
  if (!limit.success) return tooManyRequests(limit, 'Terlalu banyak pesan. Tunggu sebentar.');

  try {
    const body = await req.json();
    // Text only: an "image" would make the staff's browser load any address the sender chose.
    const { content } = body;

    if (typeof content !== 'string' || !content.trim() || content.length > 4000) {
      return NextResponse.json({ error: 'Konten pesan wajib diisi.' }, { status: 400 });
    }

    const conversation = await getOrCreateConversation(client.tenantId, client.id, 'web');
    
    const message = await sendMessage(
      conversation.id,
      'customer',
      client.id,
      content
    );

    if (conversation.subject === 'livechat' && content.trim().toLowerCase() === '!menu') {
      // The customer leaves live chat and returns to the bot
      await prisma.chatConversation.update({
        where: { id: conversation.id },
        data: { subject: null, ...resolvedConversation }
      });
      await handleWebBotReply(client.tenantId, client.id, conversation.id, content);
    } else {
      const answers = await whoAnswers(conversation);
      if (answers === 'resumed') await sendMessage(conversation.id, 'bot', null, botResumed((await tenantLocale(client.tenantId)).language));
      if (answers !== 'staff') await handleWebBotReply(client.tenantId, client.id, conversation.id, content);
      else void alertChatWaiting(conversation.id, content);
    }

    return NextResponse.json({ success: true, message });
  } catch (err) {
    console.error('Error sending client message:', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan.' }, { status: 500 });
  }
}
