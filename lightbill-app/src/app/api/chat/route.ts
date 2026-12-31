import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOrCreateConversation } from '@/lib/chat-service';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const url = new URL(req.url);
  const status = url.searchParams.get('status') || 'open'; // open, resolved, closed, all

  const where: Prisma.ChatConversationWhereInput = {
    tenantId: user.tenantId,
  };

  if (status !== 'all') {
    where.status = status;
  }

  try {
    const conversations = await prisma.chatConversation.findMany({
      where,
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            status: true,
            pppoeUser: true,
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
            createdAt: 'desc',
          },
          take: 1,
        }
      },
      orderBy: {
        lastMessageAt: 'desc',
      }
    });

    return NextResponse.json(conversations);
  } catch (err) {
    console.error('Error fetching conversations:', err);
    return NextResponse.json({ error: 'Gagal memuat daftar percakapan.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const { customerId, channel = 'web' } = body;

    if (!customerId) {
      return NextResponse.json({ error: 'ID Pelanggan wajib diisi.' }, { status: 400 });
    }

    // Only this ISP's own customer: a conversation would expose their record.
    if (!(await prisma.customer.findFirst({ where: { id: String(customerId), tenantId: user.tenantId }, select: { id: true } }))) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    const conversation = await getOrCreateConversation(user.tenantId, String(customerId), channel);
    return NextResponse.json(conversation, { status: 201 });
  } catch (err) {
    console.error('Error creating conversation:', err);
    return NextResponse.json({ error: 'Gagal membuat percakapan.' }, { status: 500 });
  }
}
