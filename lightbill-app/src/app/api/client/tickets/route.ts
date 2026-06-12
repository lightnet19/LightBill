import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const { subject, message, category } = await req.json();

    if (!subject || !subject.trim()) {
      return NextResponse.json({ error: 'Subjek laporan tiket tidak boleh kosong.' }, { status: 400 });
    }

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Deskripsi detail laporan tidak boleh kosong.' }, { status: 400 });
    }

    // Validate category or fallback to LAINNYA
    const validCategories = ['GANGGUAN', 'TAGIHAN', 'MUTASI', 'GANTI_PASSWORD', 'LAINNYA'];
    const ticketCategory = validCategories.includes(category?.toUpperCase()) ? category.toUpperCase() : 'LAINNYA';

    // Create the ticket
    const ticket = await prisma.ticket.create({
      data: {
        tenantId: client.tenantId,
        customerId: client.id,
        subject: subject.trim(),
        category: ticketCategory,
        status: 'OPEN',
        priority: 'NORMAL',
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });

    // Create the initial message
    await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        sender: 'customer',
        message: message.trim(),
        createdAt: new Date()
      }
    });

    // Log Activity
    try {
      await prisma.activityLog.create({
        data: {
          tenantId: client.tenantId,
          action: 'ticket_create',
          detail: `Tiket Baru #${ticket.id} dibuat oleh pelanggan ${client.name}. Subjek: ${ticket.subject}`
        }
      });
    } catch { /* ignore */ }

    // Fetch the updated ticket with its messages to return
    const fullTicket = await prisma.ticket.findUnique({
      where: { id: ticket.id },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' }
        }
      }
    });

    return NextResponse.json({
      success: true,
      ticket: fullTicket
    });

  } catch (err: any) {
    console.error('[Client Create Ticket API Error]', err);
    return NextResponse.json({ error: 'Gagal membuat tiket gangguan.' }, { status: 500 });
  }
}
