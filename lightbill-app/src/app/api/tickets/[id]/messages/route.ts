import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_TICKETS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const resolvedParams = await params;
  const ticketId = resolvedParams.id;

  try {
    const { message } = await req.json();

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Pesan tidak boleh kosong.' }, { status: 400 });
    }

    // Verify ticket exists in same tenant
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, tenantId: user.tenantId }
    });

    if (!ticket) {
      return NextResponse.json({ error: 'Tiket tidak ditemukan.' }, { status: 404 });
    }

    // Create ticket message
    const msg = await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        sender: user.name || 'Staff',
        message: message.trim(),
        createdAt: new Date()
      }
    });

    // Update ticket updatedAt
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { updatedAt: new Date() }
    });

    return NextResponse.json({
      success: true,
      message: msg
    });

  } catch (err: any) {
    console.error('[Admin Add Ticket Message Error]', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan.' }, { status: 500 });
  }
}
