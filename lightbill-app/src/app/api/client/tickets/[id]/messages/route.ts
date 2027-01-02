import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { ReceiptError } from '@/lib/receipt-storage';
import { readReply, saveTicketPhoto } from '@/lib/ticket-photo';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  const resolvedParams = await params;
  const ticketId = resolvedParams.id;

  try {
    const limit = await rateLimit(`client-ticket-msg:${client.id}`, 60, 60 * 60 * 1000);
    if (!limit.success) return tooManyRequests(limit);

    const body = await readReply(req);
    const { photo } = body;
    const message = body.message;
    if (typeof message !== 'string' || message.length > 5000) {
      return NextResponse.json({ error: 'Pesan tidak valid (maksimal 5000 karakter).' }, { status: 400 });
    }

    if (!photo && !message.trim()) {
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

    // Staff no longer watch a finished ticket
    if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
      return NextResponse.json({ error: 'Tiket ini sudah selesai. Buat tiket baru bila masalah masih ada.' }, { status: 409 });
    }

    // Create message
    const ticketMessage = await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        sender: 'customer',
        message: message.trim() || '📷 Foto',
        photoKey: photo ? await saveTicketPhoto(photo) : null,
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

  } catch (err) {
    if (err instanceof ReceiptError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('[Client Send Message API Error]', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan balasan.' }, { status: 500 });
  }
}
