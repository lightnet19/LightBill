import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { heldByStaff, openConversationKey } from '@/lib/chat-conversation';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { sendMessage, markAsRead, closeConversation } from '@/lib/chat-service';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ conversationId: string }> }
) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { conversationId } = await params;

  try {
    const conversation = await prisma.chatConversation.findFirst({
      where: {
        id: conversationId,
        tenantId: user.tenantId,
      },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            status: true,
            pppoeUser: true,
            pppoePass: true,
          }
        },
        staff: {
          select: {
            id: true,
            name: true,
            role: true,
          }
        },
        messages: {
          orderBy: {
            createdAt: 'asc',
          }
        }
      }
    });

    if (!conversation) {
      return NextResponse.json({ error: 'Percakapan tidak ditemukan.' }, { status: 404 });
    }

    // Mark as read by staff
    await markAsRead(conversationId, 'staff');

    return NextResponse.json(conversation);
  } catch (err) {
    console.error('Error fetching conversation details:', err);
    return NextResponse.json({ error: 'Gagal memuat percakapan.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ conversationId: string }> }
) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { conversationId } = await params;

  const owned = await prisma.chatConversation.findFirst({ where: { id: conversationId, tenantId: user.tenantId }, select: { id: true, status: true, customerId: true } });
  if (!owned) return NextResponse.json({ error: 'Percakapan tidak ditemukan.' }, { status: 404 });

  try {
    const body = await req.json();
    const { content, contentType = 'text', metadata } = body;

    if (!content) {
      return NextResponse.json({ error: 'Pesan tidak boleh kosong.' }, { status: 400 });
    }

    // A reply to a closed chat reopens it. Left closed, the customer's answer
    // would start a new one, with the bot, and without this reply.
    if (owned.status !== 'open') {
      try {
        await prisma.chatConversation.update({ where: { id: conversationId }, data: { status: 'open', openKey: openConversationKey(user.tenantId, owned.customerId) } });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        return NextResponse.json({ error: 'Pelanggan ini sudah punya percakapan baru yang masih aktif. Balas di percakapan itu.' }, { status: 409 });
      }
    }

    const message = await sendMessage(
      conversationId,
      'staff',
      user.id,
      content,
      contentType,
      metadata
    );

    return NextResponse.json(message, { status: 201 });
  } catch (err) {
    console.error('Error sending message:', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan.' }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ conversationId: string }> }
) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { conversationId } = await params;

  const owned = await prisma.chatConversation.findFirst({ where: { id: conversationId, tenantId: user.tenantId }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: 'Percakapan tidak ditemukan.' }, { status: 404 });

  try {
    const body = await req.json();
    const { action } = body; // e.g. "resolve", "assign"

    if (action === 'resolve') {
      const updated = await closeConversation(conversationId, user.id);
      return NextResponse.json(updated);
    } else if (action === 'assign') {
      const updated = await prisma.chatConversation.update({
        where: { id: conversationId, tenantId: user.tenantId },
        // Taking a chat over also silences the bot.
        data: { assignedTo: user.id, ...heldByStaff() }
      });
      return NextResponse.json(updated);
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (err) {
    console.error('Error updating conversation:', err);
    return NextResponse.json({ error: 'Gagal memperbarui percakapan.' }, { status: 500 });
  }
}
