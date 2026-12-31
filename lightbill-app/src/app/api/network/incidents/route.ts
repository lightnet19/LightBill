import { isLanguage } from '@/lib/i18n';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { INCIDENT_SCOPES, type IncidentScope, affectedWhere, ownsTarget, suggestIncidents, targetName, targetWhere } from '@/lib/network-incidents';
import { MAX_NOTICE_RECIPIENTS, noticeMessage, noticeRecipients, type NoticeKind } from '@/lib/incident-notices';
import { BlastBusyError, addEngineLog, createBlastJob, ensureWhatsAppSettings, isWhatsAppReady, runBlastJob, remainingDailyQuota } from '@/lib/whatsapp-engine';

const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

/** An estimated end time: empty means none, anything else must be a real date. */
function parseEnd(v: unknown): { ok: true; value: Date | null } | { ok: false } {
  if (v === undefined || v === null || v === '') return { ok: true, value: null };
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? { ok: false } : { ok: true, value: d };
}

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_NETWORK);
    if (!guard.ok) return guard.response;
    const { tenantId } = guard.user;

    const [active, recent, suggestions, routers, odcs, odps] = await Promise.all([
      prisma.networkIncident.findMany({
        where: { tenantId, status: 'active' },
        orderBy: { startedAt: 'desc' },
        include: { router: { select: { name: true } }, odc: { select: { name: true } }, odp: { select: { name: true } } },
      }),
      prisma.networkIncident.findMany({
        where: { tenantId, status: 'resolved' },
        orderBy: { resolvedAt: 'desc' },
        take: 20,
        include: { router: { select: { name: true } }, odc: { select: { name: true } }, odp: { select: { name: true } } },
      }),
      suggestIncidents(tenantId),
      prisma.router.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.odc.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.odp.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const withCount = await Promise.all(
      active.map(async (i) => {
        const id = (i.routerId ?? i.odcId ?? i.odpId)!;
        return { ...i, affected: await prisma.customer.count({ where: affectedWhere(tenantId, { scope: i.scope as IncidentScope, id }) }) };
      }),
    );
    // Names only (no addresses or credentials) so the form can offer targets.
    return NextResponse.json({ success: true, active: withCount, recent, suggestions, targets: { router: routers, odc: odcs, odp: odps } });
  } catch (error) {
    return serverError(error, 'api/network/incidents', 'Gagal memuat data gangguan.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return bad('Permintaan tidak valid.');
    const action = typeof body.action === 'string' ? body.action : 'create';

    if (action === 'create') {
      const scope = body.scope as IncidentScope;
      const targetId = typeof body.targetId === 'string' ? body.targetId : '';
      if (!INCIDENT_SCOPES.includes(scope) || !targetId) return bad('Pilih router, ODC, atau ODP yang terdampak.');
      if (!(await ownsTarget(user.tenantId, { scope, id: targetId }))) return bad('Target gangguan tidak ditemukan.', 404);

      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      if (!title) return bad('Judul gangguan wajib diisi.');
      const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) || null : null;
      const end = parseEnd(body.estimatedEnd);
      if (!end.ok) return bad('Perkiraan selesai bukan tanggal yang valid.');

      const dup = await prisma.networkIncident.findFirst({ where: { tenantId: user.tenantId, status: 'active', ...targetWhere({ scope, id: targetId }) }, select: { id: true } });
      if (dup) return bad('Sudah ada gangguan aktif untuk target ini. Ubah yang sudah ada.', 409);

      const incident = await prisma.networkIncident.create({
        data: { tenantId: user.tenantId, scope, ...targetWhere({ scope, id: targetId }), title, description, estimatedEnd: end.value, createdBy: user.id },
      });
      const name = await targetName(user.tenantId, { scope, id: targetId });
      await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'create_incident', detail: `Mencatat gangguan: ${title} (${scope} ${name ?? targetId})` } });
      return NextResponse.json({ success: true, message: 'Gangguan dicatat.', incident });
    }

    if (action === 'update' || action === 'resolve') {
      const id = typeof body.id === 'string' ? body.id : '';
      const incident = id ? await prisma.networkIncident.findFirst({ where: { id, tenantId: user.tenantId } }) : null;
      if (!incident) return bad('Gangguan tidak ditemukan.', 404);

      if (action === 'resolve') {
        if (incident.status === 'resolved') return bad('Gangguan ini sudah diselesaikan.', 409);
        await prisma.networkIncident.update({ where: { id }, data: { status: 'resolved', resolvedAt: new Date() } });
        await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'resolve_incident', detail: `Gangguan selesai: ${incident.title}` } });
        return NextResponse.json({ success: true, message: 'Gangguan ditandai selesai.' });
      }

      if (incident.status !== 'active') return bad('Gangguan yang sudah selesai tidak bisa diubah.', 409);
      const data: { title?: string; description?: string | null; estimatedEnd?: Date | null } = {};
      if (body.title !== undefined) {
        const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
        if (!title) return bad('Judul gangguan wajib diisi.');
        data.title = title;
      }
      if (body.description !== undefined) data.description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) || null : null;
      if (body.estimatedEnd !== undefined) {
        const end = parseEnd(body.estimatedEnd);
        if (!end.ok) return bad('Perkiraan selesai bukan tanggal yang valid.');
        data.estimatedEnd = end.value;
      }
      const updated = await prisma.networkIncident.update({ where: { id }, data });
      await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'update_incident', detail: `Memperbarui gangguan: ${updated.title}` } });
      return NextResponse.json({ success: true, message: 'Gangguan diperbarui.', incident: updated });
    }

    if (action === 'notice_preview' || action === 'notice_send') {
      const kind: NoticeKind | null = body.kind === 'start' || body.kind === 'resolved' ? body.kind : null;
      if (!kind) return bad('Jenis pemberitahuan tidak dikenal.');
      const id = typeof body.id === 'string' ? body.id : '';
      const incident = id ? await prisma.networkIncident.findFirst({ where: { id, tenantId: user.tenantId } }) : null;
      if (!incident) return bad('Gangguan tidak ditemukan.', 404);

      // "Pulih" is only worth sending to people who were told about the outage.
      if (kind === 'start' && incident.status !== 'active') return bad('Gangguan sudah selesai. Kirim kabar pulih, bukan kabar gangguan.', 409);
      if (kind === 'resolved' && incident.status !== 'resolved') return bad('Kabar pulih baru bisa dikirim setelah gangguan ditandai selesai.', 409);
      if (kind === 'resolved' && !incident.noticeAt) return bad('Pelanggan belum pernah diberi kabar gangguan ini, jadi tidak perlu kabar pulih.', 409);
      const sentAt = kind === 'start' ? incident.noticeAt : incident.resolvedNoticeAt;

      await ensureWhatsAppSettings(user.tenantId);
      const { recipients, skippedNoPhone, skippedInactive } = await noticeRecipients(user.tenantId, incident);
      // What is left of today's limit: a notice must not stop half way.
      const cap = Math.min(MAX_NOTICE_RECIPIENTS, remainingDailyQuota(user.tenantId));
      const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true, language: true } });
      const make = (customerName: string, about: { title: string; estimatedEnd: Date | null } = incident) =>
        noticeMessage(kind, { isp: tenant?.name ?? 'ISP Anda', timezone: user.timezone, language: isLanguage(tenant?.language) ? tenant.language : 'id', customerName, title: about.title, estimatedEnd: about.estimatedEnd });

      if (action === 'notice_preview') {
        return NextResponse.json({
          success: true,
          kind,
          recipients: recipients.length,
          skippedNoPhone,
          skippedInactive,
          alreadySentAt: sentAt,
          whatsappReady: isWhatsAppReady(user.tenantId),
          max: cap,
          tooMany: recipients.length > cap,
          sample: make('Budi'),
        });
      }

      if (sentAt) return bad('Kabar ini sudah pernah dikirim untuk gangguan ini.', 409);
      if (!isWhatsAppReady(user.tenantId)) return bad('WhatsApp belum terhubung. Hubungkan dulu di halaman WhatsApp.', 409);
      if (recipients.length === 0) return bad('Tidak ada pelanggan aktif dengan nomor WhatsApp di area ini.');
      if (recipients.length > cap) return bad(`Penerima (${recipients.length}) melebihi batas ${cap} (sisa kuota WhatsApp hari ini, maksimal ${MAX_NOTICE_RECIPIENTS} per pengiriman). Gangguan tetap dicatat dan dijawab oleh agen; persempit ke ODP bila ingin mengirim kabar.`);

      // Claim the send first: of two simultaneous requests only one can win.
      const markers = kind === 'start' ? { noticeAt: new Date(), noticeCount: recipients.length } : { resolvedNoticeAt: new Date(), resolvedNoticeCount: recipients.length };
      const cleared = kind === 'start' ? { noticeAt: null, noticeCount: 0 } : { resolvedNoticeAt: null, resolvedNoticeCount: 0 };
      const claimed = await prisma.networkIncident.updateMany({
        where: { id, tenantId: user.tenantId, ...(kind === 'start' ? { noticeAt: null } : { resolvedNoticeAt: null }) },
        data: markers,
      });
      if (claimed.count === 0) return bad('Kabar ini sudah pernah dikirim untuk gangguan ini.', 409);

      try {
        createBlastJob({
          tenantId: user.tenantId,
          staffId: user.id,
          cohort: `gangguan-${kind}:${incident.id.slice(-6)}`,
          // Sending takes long: an outage that is over is no longer announced.
          queue: recipients.map((r) => ({
            phone: `+${r.phone}`, message: make(r.name), customerId: r.customerId, customerName: r.name,
            refresh: kind === 'start' ? async () => {
              const now = await prisma.networkIncident.findFirst({ where: { id, tenantId: user.tenantId, status: 'active' } });
              return now ? make(r.name, now) : null;
            } : undefined,
          })),
        });
      } catch (err) {
        await prisma.networkIncident.update({ where: { id }, data: cleared });
        if (err instanceof BlastBusyError) return bad(err.message, 409);
        throw err;
      }
      runBlastJob(user.tenantId).catch((err) => addEngineLog(user.tenantId, `[BLAST] Pemberitahuan gangguan gagal berjalan: ${err instanceof Error ? err.message : String(err)}`));
      await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'incident_notice', detail: `Kabar ${kind === 'start' ? 'gangguan' : 'pulih'} diantrekan ke ${recipients.length} pelanggan: ${incident.title}` } });
      return NextResponse.json({ success: true, message: `Kabar diantrekan untuk ${recipients.length} pelanggan, dikirim bertahap dengan proteksi anti-ban.`, queued: recipients.length });
    }

    return bad('Aksi tidak dikenal.');
  } catch (error) {
    return serverError(error, 'api/network/incidents', 'Gagal menyimpan data gangguan.');
  }
}
