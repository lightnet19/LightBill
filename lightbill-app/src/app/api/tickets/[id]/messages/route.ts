import { tenantLocale } from '@/lib/tenant-zone';
import { say } from '@/lib/i18n';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { sendNotification } from '@/lib/notification-service';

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
      where: { id: ticketId, tenantId: user.tenantId },
      include: { customer: { select: { name: true } } }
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

    // Otherwise the customer only finds the answer by opening the portal.
    const { language: lang } = await tenantLocale(user.tenantId);
    const officer = user.name || say(lang, 'Staf', 'Staff');
    const { success: notified } = await sendNotification(ticket.customerId, {
      subject: say(lang, 'Balasan untuk Laporan Anda', 'A reply to your report'),
      text: say(lang,
        `💬 *BALASAN LAPORAN*\n\nHalo Kak *${ticket.customer.name}*,\n\nPetugas kami (${officer}) membalas laporan Anda *"${ticket.subject}"*:\n\n${msg.message}\n\n_Untuk membalas, buka laporan ini di Portal Pelanggan._`,
        `💬 *REPLY TO YOUR REPORT*\n\nHello *${ticket.customer.name}*,\n\n${officer} replied to your report *"${ticket.subject}"*:\n\n${msg.message}\n\n_To answer, open this report in the customer portal._`),
    });

    return NextResponse.json({
      success: true,
      notified,
      message: msg
    });

  } catch (err) {
    console.error('[Admin Add Ticket Message Error]', err);
    return NextResponse.json({ error: 'Gagal mengirim pesan.' }, { status: 500 });
  }
}
