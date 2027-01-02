import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { parseStaffAlerts, sendTestAlert, validateStaffAlerts } from '@/lib/staff-alerts';
import { listWhatsAppGroups } from '@/lib/whatsapp-engine';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_SETTINGS);
    if (!guard.ok) return guard.response;
    const tenant = await prisma.tenant.findUnique({ where: { id: guard.user.tenantId }, select: { staffAlerts: true, telegramBotToken: true } });
    return NextResponse.json({
      success: true,
      config: parseStaffAlerts(tenant?.staffAlerts),
      telegramReady: !!tenant?.telegramBotToken,
      groups: await listWhatsAppGroups(guard.user.tenantId),
    });
  } catch (error) {
    return serverError(error, 'api/settings/staff-alerts');
  }
}

export async function PUT(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_SETTINGS);
    if (!guard.ok) return guard.response;
    const config = validateStaffAlerts(await request.json());
    if (typeof config === 'string') return NextResponse.json({ success: false, error: config }, { status: 400 });
    await prisma.tenant.update({ where: { id: guard.user.tenantId }, data: { staffAlerts: JSON.stringify(config) } });
    await prisma.activityLog.create({
      data: { tenantId: guard.user.tenantId, staffId: guard.user.id, action: 'save_staff_alerts', detail: `Pemberitahuan staf: ${config.recipients.length} penerima` },
    });
    return NextResponse.json({ success: true, config });
  } catch (error) {
    return serverError(error, 'api/settings/staff-alerts');
  }
}

/** Sends a test message to one recipient, saved or not. */
export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_SETTINGS);
    if (!guard.ok) return guard.response;
    const body = await request.json();
    const checked = validateStaffAlerts({ recipients: [{ ...body, name: 'uji', escalation: true }] });
    if (typeof checked === 'string') return NextResponse.json({ success: false, error: checked }, { status: 400 });
    if (!(await sendTestAlert(guard.user.tenantId, checked.recipients[0]))) {
      return NextResponse.json({ success: false, error: 'Pesan uji tidak terkirim. Periksa tujuan dan sambungan WhatsApp atau bot Telegram.' }, { status: 502 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverError(error, 'api/settings/staff-alerts');
  }
}
