import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  const resolvedParams = await params;
  const ticketId = resolvedParams.id;

  try {
    const { message } = await req.json();

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Isi pesan tidak boleh kosong.' }, { status: 400 });
    }

    // Verify ticket exists and belongs to customer
    const ticket = await prisma.ticket.findFirst({
      where: {
        id: ticketId,
        customerId: client.id,
        tenantId: client.tenantId
      }
    });

    if (!ticket) {
      return NextResponse.json({ error: 'Tiket tidak ditemukan atau akses ditolak.' }, { status: 404 });
    }

    // Create message
    const ticketMessage = await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        sender: 'customer',
        message: message.trim(),
        createdAt: new Date()
      }
    });

    // Update ticket's updatedAt field
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { updatedAt: new Date() }
    });

    return NextResponse.json({
      success: true,
      message: ticketMessage
    });

  } catch (err: any) {
    console.error('[Client Send Message API Error]', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan balasan.' }, { status: 500 });
  }
}
