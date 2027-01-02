import { tenantLocale } from '@/lib/tenant-zone';
import { say } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { sendNotification } from '@/lib/notification-service';
import { alertAssigned } from '@/lib/staff-alerts';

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
    const { action, staffId, note } = await req.json();

    if (!action) {
      return NextResponse.json({ error: 'Aksi (action) harus ditentukan.' }, { status: 400 });
    }

    // Verify ticket exists
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, tenantId: user.tenantId },
      include: {
        customer: true,
        tenant: true
      }
    });

    if (!ticket) {
      return NextResponse.json({ error: 'Tiket tidak ditemukan.' }, { status: 404 });
    }

    let updatedStatus = ticket.status;
    let updatedStaffId = ticket.staffId;
    let updatedResolvedAt = ticket.resolvedAt;
    let logDetail = '';
    let incentiveNote = '';
    let notificationText = '';
    const { language: lang } = await tenantLocale(user.tenantId);
    let notificationSubject = '';

    // Action Workflow Logic
    if (action === 'CLAIM') {
      // Claimed in one step: not a closed ticket, nor one a colleague is working on.
      const claimed = await prisma.ticket.updateMany({
        where: {
          id: ticket.id, tenantId: user.tenantId, status: { not: 'CLOSED' },
          OR: [{ status: { not: 'IN_PROGRESS' } }, { staffId: null }, { staffId: user.id }],
        },
        data: { status: 'IN_PROGRESS', staffId: user.id },
      });
      if (claimed.count === 0) {
        return NextResponse.json({ error: 'Tiket sudah ditutup atau sedang ditangani teknisi lain. Muat ulang halaman; untuk mengalihkan, gunakan penugasan.' }, { status: 409 });
      }
      updatedStatus = 'IN_PROGRESS';
      updatedResolvedAt = null; // a resolved ticket is open again
      updatedStaffId = user.id;
      logDetail = say(lang, `Teknisi ${user.name} mengklaim tiket ini secara mandiri.`, `${user.name} took this ticket.`);
      notificationSubject = say(lang, 'Laporan Anda Sedang Diproses', 'Your report is being handled');
      notificationText = say(lang,
        `🛠️ *UPDATE LAPORAN GANGGUAN*\n\nHalo Kak *${ticket.customer.name}*,\n\nLaporan Anda: *"${ticket.subject}"* sedang ditangani/diproses oleh tim kami (${user.name}).\n\nTerima kasih atas kesabaran Anda.`,
        `🛠️ *UPDATE ON YOUR REPORT*\n\nHello *${ticket.customer.name}*,\n\nOur team (${user.name}) is now working on your report: *"${ticket.subject}"*.\n\nThank you for your patience.`);
    } 
    else if (action === 'ASSIGN') {
      if (!staffId) {
        return NextResponse.json({ error: 'Teknisi (staffId) harus ditentukan.' }, { status: 400 });
      }
      
      const targetStaff = await prisma.staff.findFirst({
        where: { id: staffId, tenantId: user.tenantId }
      });
      
      if (!targetStaff) {
        return NextResponse.json({ error: 'Teknisi tidak ditemukan.' }, { status: 404 });
      }
      if (!targetStaff.isActive || targetStaff.role === 'reseller' || !can(targetStaff.role, Action.MANAGE_TICKETS)) {
        return NextResponse.json({ error: `${targetStaff.name} tidak bisa menangani tiket (akun nonaktif atau bukan petugas tiket).` }, { status: 400 });
      }

      updatedStatus = 'IN_PROGRESS';
      updatedResolvedAt = null; // a resolved ticket is open again
      updatedStaffId = staffId;
      if (staffId !== user.id && staffId !== ticket.staffId) void alertAssigned(ticket.id, staffId);
      logDetail = say(lang, `Admin ${user.name} menugaskan tiket ini kepada teknisi ${targetStaff.name}.`, `${user.name} assigned this ticket to ${targetStaff.name}.`);
      notificationSubject = say(lang, 'Laporan Anda Sedang Diproses', 'Your report is being handled');
      notificationText = say(lang,
        `🛠️ *UPDATE LAPORAN GANGGUAN*\n\nHalo Kak *${ticket.customer.name}*,\n\nLaporan Anda: *"${ticket.subject}"* sedang ditangani/diproses oleh tim kami (${targetStaff.name}).\n\nTerima kasih atas kesabaran Anda.`,
        `🛠️ *UPDATE ON YOUR REPORT*\n\nHello *${ticket.customer.name}*,\n\nOur team (${targetStaff.name}) is now working on your report: *"${ticket.subject}"*.\n\nThank you for your patience.`);
    } 
    else if (action === 'RESOLVE') {
      updatedStatus = 'RESOLVED';
      updatedResolvedAt = new Date();
      // Claim the transition atomically: only one request resolves the ticket
      // (and credits the SLA incentive), however many arrive at once.
      const claimed = await prisma.ticket.updateMany({
        where: { id: ticket.id, tenantId: user.tenantId, status: { notIn: ['RESOLVED', 'CLOSED'] } },
        data: { status: 'RESOLVED', resolvedAt: updatedResolvedAt },
      });
      if (claimed.count === 0) {
        return NextResponse.json({ error: 'Tiket sudah diselesaikan atau ditutup.' }, { status: 409 });
      }
      logDetail = say(lang, `Tiket ditandai selesai (RESOLVED) oleh ${user.name}.`, `${user.name} marked this ticket as resolved.`);
      notificationSubject = say(lang, 'Laporan Anda Telah Selesai', 'Your report is resolved');
      notificationText = say(lang,
        `✅ *LAPORAN SELESAI DITANGANI*\n\nHalo Kak *${ticket.customer.name}*,\n\nLaporan Anda: *"${ticket.subject}"* telah dinyatakan SELESAI/RESOLVED oleh tim teknisi kami.\n\nSilakan cek kembali koneksi internet Anda. Terima kasih.`,
        `✅ *YOUR REPORT IS RESOLVED*\n\nHello *${ticket.customer.name}*,\n\nOur technicians have marked your report *"${ticket.subject}"* as resolved.\n\nPlease check your connection. Thank you.`);

      // Calculate SLA Incentive
      const finalStaffId = ticket.staffId || user.id;
      const durationMs = updatedResolvedAt.getTime() - ticket.createdAt.getTime();
      const durationHours = durationMs / (1000 * 60 * 60);

      const tenantConfig = await prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: { payrollTicketSlaHours: true }
      });
      const slaHours = tenantConfig?.payrollTicketSlaHours ?? 24;

      if (durationHours <= slaHours && finalStaffId) {
        const profile = await prisma.payrollProfile.findUnique({
          where: { staffId: finalStaffId }
        });
        if (profile && profile.ticketIncentive > 0) {
          // One incentive per ticket, whoever resolves it again after a reopen.
          const existingLog = await prisma.incentiveLog.findFirst({
            where: {
              tenantId: user.tenantId,
              type: 'TICKET_RESOLVED',
              referenceId: ticket.id
            }
          });
          if (!existingLog) {
            await prisma.incentiveLog.create({
              data: {
                tenantId: user.tenantId,
                staffId: finalStaffId,
                type: 'TICKET_RESOLVED',
                amount: profile.ticketIncentive,
                referenceId: ticket.id
              }
            });
            // Kept out of logDetail: the customer reads that in the ticket history.
            incentiveNote = ` Insentif SLA ${formatMoney(profile.ticketIncentive, user.currency)} ditambahkan.`;
          }
        }
      }
    } 
    else if (action === 'PENDING') {
      updatedStatus = 'PENDING';
      updatedResolvedAt = null;
      logDetail = say(lang, `Tiket diubah ke status PENDING oleh ${user.name}. Alasan: ${note || '-'}`, `${user.name} put this ticket on hold. Reason: ${note || '-'}`);
    } 
    else if (action === 'CLOSE') {
      updatedStatus = 'CLOSED';
      updatedResolvedAt = ticket.resolvedAt ?? new Date();
      logDetail = say(lang, `Tiket ditutup (CLOSED) oleh ${user.name}.`, `${user.name} closed this ticket.`);
    }
    else {
      return NextResponse.json({ error: `Aksi tidak dikenal: ${action}` }, { status: 400 });
    }

    // Update Ticket in DB
    const updatedTicket = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: updatedStatus,
        // Only what this action decided: a colleague may have changed the assignee meanwhile.
        ...(updatedStaffId !== ticket.staffId ? { staffId: updatedStaffId } : {}),
        resolvedAt: updatedResolvedAt,
        updatedAt: new Date()
      },
      include: {
        staff: {
          select: {
            id: true,
            name: true,
            role: true
          }
        }
      }
    });

    // Create system message in ticket history if note was provided
    if (note || logDetail) {
      await prisma.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          sender: 'Sistem',
          message: note && !logDetail.includes(note) ? `${logDetail} Info: ${note}` : logDetail,
          createdAt: new Date()
        }
      });
    }

    // Log Activity
    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: `ticket_${action.toLowerCase()}`,
        detail: `Tiket #${ticket.id} (${ticket.subject}) diubah lewat aksi ${action}. Detail: ${logDetail}${incentiveNote}`
      }
    });

    // Send WhatsApp/Notification to customer if relevant
    if (notificationText) {
      await sendNotification(ticket.customerId, {
        subject: notificationSubject,
        text: notificationText
      });
    }

    return NextResponse.json({
      success: true,
      ticket: updatedTicket
    });
  } catch (err) {
    console.error('[Admin Ticket Action Error]', err);
    return NextResponse.json({ error: 'Gagal memproses aksi tiket.' }, { status: 500 });
  }
}
