import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { checkAndNotifySlaBreaches } from '@/lib/sla-monitor';
import { alertNewTicket } from '@/lib/staff-alerts';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_TICKETS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  // Trigger SLA breach checks in the background
  checkAndNotifySlaBreaches().catch((err) => {
    console.error('[GET /api/tickets] SLA Background check error:', err);
  });

  const searchParams = req.nextUrl.searchParams;
  const category = searchParams.get('category') || '';
  const status = searchParams.get('status') || '';
  const priority = searchParams.get('priority') || '';

  const where: Prisma.TicketWhereInput = { tenantId: user.tenantId };

  if (category) {
    where.category = category.toUpperCase();
  }
  if (status) {
    where.status = status.toUpperCase();
  }
  if (priority) {
    where.priority = priority.toUpperCase();
  }

  try {
    const tickets = await prisma.ticket.findMany({
      where,
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            pppoeUser: true,
            phone: true,
            status: true,
            address: true
          }
        },
        staff: {
          select: {
            id: true,
            name: true,
            username: true,
            role: true
          }
        },
        messages: {
          orderBy: {
            createdAt: 'asc'
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    const now = new Date();
    const SLA_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 Hours

    // Map tickets to calculate dynamic SLA breach status
    const ticketsWithSla = tickets.map((ticket) => {
      const isGangguan = ticket.category === 'GANGGUAN';
      const isNotResolved = ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED';
      const createdTime = new Date(ticket.createdAt).getTime();
      const elapsed = now.getTime() - createdTime;
      const isSlaBreached = isGangguan && isNotResolved && elapsed > SLA_LIMIT_MS;

      return {
        ...ticket,
        isSlaBreached,
        elapsedHours: Math.floor(elapsed / (60 * 60 * 1000))
      };
    });

    // Sort: SLA Breached & OPEN/IN_PROGRESS first, then rest by createdAt desc
    ticketsWithSla.sort((a, b) => {
      const aScore = (a.isSlaBreached ? 1000 : 0) + (['OPEN', 'IN_PROGRESS'].includes(a.status) ? 100 : 0);
      const bScore = (b.isSlaBreached ? 1000 : 0) + (['OPEN', 'IN_PROGRESS'].includes(b.status) ? 100 : 0);
      if (aScore !== bScore) {
        return bScore - aScore;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return NextResponse.json({
      success: true,
      tickets: ticketsWithSla
    });
  } catch (err) {
    console.error('[Admin Get Tickets Error]', err);
    return NextResponse.json({ error: 'Gagal memuat data tiket.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_TICKETS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const { customerId, subject, category, priority, message } = await req.json();

    if (!customerId) {
      return NextResponse.json({ error: 'Pelanggan wajib dipilih.' }, { status: 400 });
    }
    if (!subject || !subject.trim()) {
      return NextResponse.json({ error: 'Subjek tiket tidak boleh kosong.' }, { status: 400 });
    }
    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Pesan pertama tidak boleh kosong.' }, { status: 400 });
    }

    const validCategories = ['GANGGUAN', 'TAGIHAN', 'MUTASI', 'GANTI_PASSWORD', 'LAINNYA'];
    const ticketCategory = validCategories.includes(category?.toUpperCase()) ? category.toUpperCase() : 'LAINNYA';

    const validPriorities = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
    const ticketPriority = validPriorities.includes(priority?.toUpperCase()) ? priority.toUpperCase() : 'NORMAL';

    // Verify customer belongs to same tenant
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, tenantId: user.tenantId }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    const ticket = await prisma.ticket.create({
      data: {
        tenantId: user.tenantId,
        customerId: customerId,
        // Field staff and administrators who open a ticket become its first assignee.
        staffId: ['teknisi', 'admin', 'owner'].includes(user.role) ? user.id : null,
        subject: subject.trim(),
        category: ticketCategory,
        status: 'OPEN',
        priority: ticketPriority,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });

    // Create the message
    await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        sender: user.name || 'Staff',
        message: message.trim(),
        createdAt: new Date()
      }
    });

    // Log Activity
    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'ticket_create_admin',
        detail: `Tiket Baru #${ticket.id} dibuat oleh staf ${user.name} untuk pelanggan ${customer.name}. Subjek: ${ticket.subject}`
      }
    });

    void alertNewTicket(ticket.id);
    return NextResponse.json({
      success: true,
      ticket
    });
  } catch (err) {
    console.error('[Admin Create Ticket Error]', err);
    return NextResponse.json({ error: 'Gagal membuat tiket.' }, { status: 500 });
  }
}
