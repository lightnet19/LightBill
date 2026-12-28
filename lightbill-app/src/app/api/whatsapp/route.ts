import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import {
  waEngine,
  startWhatsAppEngine,
  stopWhatsAppEngine,
  disconnectWhatsAppEngine,
  hasSavedWhatsAppSession,
  sendWhatsAppMessage,
  addEngineLog,
  createBlastJob,
  saveWhatsAppSettings,
  ensureWhatsAppSettings,
  BlastBusyError,
  blastConfigError,
  runBlastJob,
  pauseBlastJob,
  resumeBlastJob,
  BlastQueueItem,
} from '@/lib/whatsapp-engine';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';
import { generatePppoePassword } from '@/lib/pppoe-generator';
import { AI_PROVIDERS } from '@/lib/ai/provider';
import { getServerBaseUrl } from '@/lib/server-url';
import { appTimezone, endOfZonedDay, periodOf, startOfZonedDay, zonedParts } from '@/lib/time';
import { findCustomerByPhone } from '@/lib/customer-by-phone';
import { notVoucherOrderWhere } from '@/lib/hotspot-customer';
import { billReply, unpaidInvoicesArgs } from '@/lib/bot-billing';
import { renderTemplate, templateValues } from '@/lib/message-template';

/** "2031-05-10" from a date input; anything else is read as an instant. */
function dateParts(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? { year: +m[1], month: +m[2], day: +m[3] } : zonedParts(new Date(value));
}

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.SEND_MESSAGES);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    await ensureWhatsAppSettings();

    const templates = await prisma.template.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { type: 'asc' },
    });

    const botLogs = await prisma.activityLog.findMany({
      where: {
        tenantId: user.tenantId,
        action: { in: ['whatsapp_send', 'whatsapp_bot_received', 'whatsapp_bot_replied'] }
      },
      orderBy: { createdAt: 'desc' },
      take: 20
    });

    // The gateway API key and the device-pairing QR code grant control of the
    // ISP's WhatsApp account: only messaging managers may see them.
    const canManage = can(user, Action.MANAGE_MESSAGING);
    const settings = {
      gatewayMode: waEngine.gatewayMode,
      apiUrl: waEngine.apiUrl,
      apiKey: canManage ? waEngine.apiKey : undefined,
      phoneNumber: waEngine.phoneNumber,
      botEnabled: waEngine.botEnabled,
      localStatus: waEngine.status,
      localUptime: waEngine.uptime
        ? Math.floor((Date.now() - waEngine.uptime.getTime()) / 60000) + 'm'
        : '0m',
      localMemoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB',
      localQrCode: canManage ? waEngine.qrCode : null,
      localHasSavedSession: hasSavedWhatsAppSession(),
      dailySentCount: waEngine.dailySentCount,
      dailyLimit: waEngine.defaultBlastConfig.dailyLimit,
      blastConfig: waEngine.defaultBlastConfig,
    };

    // Serialize blast job (without full queue for perf)
    let blastJob = null;
    if (waEngine.blastJob) {
      const j = waEngine.blastJob;
      blastJob = {
        id: j.id,
        cohort: j.cohort,
        totalTargets: j.totalTargets,
        sentCount: j.sentCount,
        failedCount: j.failedCount,
        status: j.status,
        startedAt: j.startedAt,
        finishedAt: j.finishedAt,
        processedIndex: j.processedIndex,
        logs: j.logs.slice(-30), // last 30 lines only
        progressPct: j.totalTargets > 0
          ? Math.round((j.processedIndex / j.totalTargets) * 100)
          : 0,
      };
    }

    const aiRow = canManage
      ? await prisma.tenant.findUnique({
          where: { id: user.tenantId },
          select: { aiAgentEnabled: true, aiProvider: true, aiModel: true, aiApiKey: true, aiPersonaName: true, aiInfo: true, aiHourlyLimit: true, aiDailyLimit: true },
        })
      : null;
    // The AI key is never sent back, only whether one is saved.
    const ai = aiRow && {
      enabled: aiRow.aiAgentEnabled, provider: aiRow.aiProvider, model: aiRow.aiModel ?? '', hasApiKey: !!aiRow.aiApiKey,
      personaName: aiRow.aiPersonaName ?? '', info: aiRow.aiInfo ?? '', hourlyLimit: aiRow.aiHourlyLimit, dailyLimit: aiRow.aiDailyLimit,
    };

    return NextResponse.json({
      success: true,
      templates,
      botLogs,
      settings,
      ai,
      localLogs: waEngine.logs,
      blastJob,
    });
  } catch (error) {
    return serverError(error, 'api/whatsapp');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.SEND_MESSAGES);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    await ensureWhatsAppSettings();

    const body = await request.json();
    const { action, settings, templateId, title, content, type,
            cohort, customText, incomingMessage, incomingSender,
            blastConfig } = body;

    // Sending individual messages needs SEND_MESSAGES (checked above). Gateway
    // control, blasts and templates need MANAGE_MESSAGING; sending PPPoE
    // credentials also needs VIEW_CUSTOMER_SECRETS.
    const MANAGE_ACTIONS = ['save_settings', 'save_ai_settings', 'start_local', 'disconnect_local', 'stop_local', 'local_clear_logs',
      'blast_pause', 'blast_resume', 'blast_clear', 'send_blast', 'save_template', 'simulate_message'];
    if (MANAGE_ACTIONS.includes(action) && !can(user, Action.MANAGE_MESSAGING)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    if (action === 'send_credentials' && !can(user, Action.VIEW_CUSTOMER_SECRETS)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    if (action === 'simulate_message' && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Simulasi tidak tersedia di produksi.' }, { status: 404 });
    }

    // ── Save Settings ──────────────────────────────────────────────
    if (action === 'save_settings') {
      const configError = blastConfigError(blastConfig);
      if (configError) return NextResponse.json({ success: false, error: configError }, { status: 400 });
      if (settings && settings.gatewayMode !== undefined && !['local', 'cloud'].includes(settings.gatewayMode)) {
        return NextResponse.json({ success: false, error: 'Mode gateway tidak valid.' }, { status: 400 });
      }
      // Saved to the database (API key encrypted) so they survive a restart.
      await saveWhatsAppSettings(user.tenantId, settings, blastConfig);
      if (blastConfig) {
        addEngineLog(`[CONFIG] Blast config diperbarui: delay ${waEngine.defaultBlastConfig.minDelayMs/1000}s–${waEngine.defaultBlastConfig.maxDelayMs/1000}s, batch ${waEngine.defaultBlastConfig.batchSize}.`);
      }
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_save_settings', detail: `Mode: ${waEngine.gatewayMode}. Bot: ${waEngine.botEnabled}` }
      });
      return NextResponse.json({ success: true, message: 'Pengaturan disimpan.' });
    }

    // ── AI agent settings ──────────────────────────────────────────
    if (action === 'save_ai_settings') {
      const a = (body.ai ?? {}) as Record<string, unknown>;
      const data: Record<string, unknown> = {};
      const bad = (error: string) => NextResponse.json({ success: false, error }, { status: 400 });
      if (a.enabled !== undefined) data.aiAgentEnabled = a.enabled === true;
      if (a.provider !== undefined) {
        if (typeof a.provider !== 'string' || !(AI_PROVIDERS as readonly string[]).includes(a.provider)) return bad('Penyedia AI tidak dikenal.');
        data.aiProvider = a.provider;
      }
      if (a.model !== undefined) {
        if (typeof a.model !== 'string' || a.model.length > 100) return bad('Nama model tidak valid.');
        data.aiModel = a.model.trim() || null;
      }
      if (a.apiKey !== undefined) {
        // '' keeps the saved key; null removes it.
        if (a.apiKey !== null && (typeof a.apiKey !== 'string' || a.apiKey.length > 300)) return bad('API key tidak valid.');
        if (a.apiKey === null) data.aiApiKey = null;
        else if (a.apiKey.trim()) data.aiApiKey = a.apiKey.trim();
      }
      if (a.personaName !== undefined) {
        if (typeof a.personaName !== 'string' || a.personaName.length > 40) return bad('Nama asisten maksimal 40 karakter.');
        data.aiPersonaName = a.personaName.trim() || null;
      }
      if (a.info !== undefined) {
        if (typeof a.info !== 'string' || a.info.length > 2000) return bad('Info umum maksimal 2000 karakter.');
        data.aiInfo = a.info.trim() || null;
      }
      for (const [field, key, min, max] of [['hourlyLimit', 'aiHourlyLimit', 1, 200], ['dailyLimit', 'aiDailyLimit', 10, 100000]] as const) {
        if (a[field] === undefined) continue;
        if (!Number.isInteger(a[field]) || (a[field] as number) < min || (a[field] as number) > max) return bad(`Batas ${field === 'hourlyLimit' ? 'per jam' : 'harian'} harus ${min}–${max}.`);
        data[key] = a[field];
      }
      if (data.aiAgentEnabled === true) {
        // Switching on needs a complete setup, so the agent never starts half-configured.
        const current = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { aiModel: true, aiApiKey: true } });
        const model = 'aiModel' in data ? data.aiModel : current?.aiModel;
        const key = 'aiApiKey' in data ? data.aiApiKey : current?.aiApiKey;
        if (!model || !key) return bad('Isi model dan API key AI sebelum mengaktifkan agen.');
      }
      await prisma.tenant.update({ where: { id: user.tenantId }, data });
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_save_ai_settings', detail: `Agen AI: ${data.aiAgentEnabled === undefined ? 'tidak berubah' : data.aiAgentEnabled ? 'aktif' : 'nonaktif'}` },
      });
      return NextResponse.json({ success: true, message: 'Pengaturan agen AI disimpan.' });
    }

    // ── Engine Control ─────────────────────────────────────────────
    if (action === 'start_local') {
      startWhatsAppEngine(); // non-blocking
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_local_start', detail: 'Memulai embedded Baileys engine' }
      });
      return NextResponse.json({ success: true, message: 'Engine sedang diinisialisasi...' });
    }

    if (action === 'disconnect_local') {
      await disconnectWhatsAppEngine();
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_local_disconnect', detail: 'Koneksi diputus sementara; login WhatsApp tetap tersimpan' }
      });
      return NextResponse.json({ success: true, message: 'Koneksi diputus. Login tersimpan; sambungkan lagi tanpa scan.' });
    }

    if (action === 'stop_local') {
      await stopWhatsAppEngine();
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_local_stop', detail: 'Engine dihentikan' }
      });
      return NextResponse.json({ success: true, message: 'Engine dihentikan.' });
    }

    if (action === 'local_clear_logs') {
      waEngine.logs = [`[SYSTEM] Log dibersihkan (${new Date().toLocaleTimeString('id-ID', { timeZone: appTimezone() })}).`];
      return NextResponse.json({ success: true });
    }

    // ── Blast Controls ─────────────────────────────────────────────
    if (action === 'blast_pause') {
      pauseBlastJob();
      return NextResponse.json({ success: true, message: 'Blast dijeda.' });
    }

    if (action === 'blast_resume') {
      resumeBlastJob();
      return NextResponse.json({ success: true, message: 'Blast dilanjutkan.' });
    }

    if (action === 'blast_clear') {
      waEngine.blastJob = null;
      return NextResponse.json({ success: true, message: 'Riwayat blast dihapus.' });
    }

    // ── Send Blast (Queue Mode) ────────────────────────────────────
    if (action === 'send_blast') {
      if (!cohort || !customText) {
        return NextResponse.json({ success: false, error: 'Cohort dan teks pesan wajib diisi.' }, { status: 400 });
      }

      // Block if another blast is running
      if (waEngine.blastJob && waEngine.blastJob.status === 'running') {
        return NextResponse.json({ success: false, error: 'Blast sedang berjalan. Tunggu selesai atau jeda dulu.' }, { status: 400 });
      }

      // Fetch targets
      // Customers (with package and latest invoice) or mitra contacts.
      type BlastInvoice = { id: string; amount: number; totalAmount: number | null; dueDate: Date; period: string };
      let customers: Array<{
        id: string;
        name: string | null;
        phone: string | null;
        package?: { name: string } | null;
        invoices?: BlastInvoice[];
        matchedInvoice?: BlastInvoice;
      }> = [];
      if (cohort === 'all') {
        customers = await prisma.customer.findMany({
          where: { tenantId: user.tenantId, phone: { not: null } },
          include: { package: true, invoices: { ...unpaidInvoicesArgs(), take: 1 } }
        });
      } else if (cohort === 'isolir') {
        customers = await prisma.customer.findMany({
          where: { tenantId: user.tenantId, status: 'isolir', phone: { not: null } },
          include: { package: true, invoices: { ...unpaidInvoicesArgs(), take: 1 } }
        });
      } else if (cohort === 'unpaid') {
        const { dueDateStart, dueDateEnd } = body;
        const invoiceWhere: Prisma.InvoiceWhereInput = {
          tenantId: user.tenantId,
          status: { in: ['terbit', 'jatuh_tempo'] },
          ...notVoucherOrderWhere,
        };
        
        if (dueDateStart || dueDateEnd) {
          invoiceWhere.dueDate = {};
          // Whole calendar days in the ISP's timezone; due dates sit at the end of the day.
          if (dueDateStart) invoiceWhere.dueDate.gte = startOfZonedDay(dateParts(dueDateStart));
          if (dueDateEnd) invoiceWhere.dueDate.lte = endOfZonedDay(dateParts(dueDateEnd));
        }

        const invs = await prisma.invoice.findMany({
          where: invoiceWhere,
          orderBy: { period: 'asc' }, // the first per customer is the oldest
          include: {
            customer: {
              include: { package: true, invoices: { ...unpaidInvoicesArgs(), take: 1 } }
            }
          }
        });
        const seen = new Set<string>();
        for (const inv of invs) {
          if (!seen.has(inv.customer.id) && inv.customer.phone) {
            const cust = { ...inv.customer, matchedInvoice: inv };
            customers.push(cust);
            seen.add(inv.customer.id);
          }
        }
      } else if (cohort === 'custom') {
        const { customCustomerIds } = body;
        if (!customCustomerIds || !Array.isArray(customCustomerIds) || customCustomerIds.length === 0) {
          return NextResponse.json({ success: false, error: 'Pilih minimal satu target kontak untuk pengiriman kustom.' }, { status: 400 });
        }
        customers = await prisma.customer.findMany({
          where: {
            tenantId: user.tenantId,
            id: { in: customCustomerIds },
            phone: { not: null }
          },
          include: { package: true, invoices: { ...unpaidInvoicesArgs(), take: 1 } }
        });
      } else if (cohort === 'mitra') {
        const mitras = await prisma.mitra.findMany({ where: { tenantId: user.tenantId } });
        customers = mitras.filter((m) => m.phone).map((m) => ({ id: m.id, name: m.name, phone: m.phone }));
      }

      if (customers.length === 0) {
        return NextResponse.json({ success: false, error: 'Tidak ada target kontak untuk cohort ini.' }, { status: 400 });
      }

      // The ISP's configured URL; the Host header is only the last resort.
      const tenant = await prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: { name: true, phone: true, waPhoneNumber: true, lnbServerUrl: true },
      });
      const baseUrl = getServerBaseUrl(request, tenant);

      // Build queue with personalised messages using actual database values
      const queue: BlastQueueItem[] = customers.map((c) => {
        const values = templateValues({
          customerName: c.name,
          customerId: c.id,
          packageName: c.package?.name,
          invoice: c.matchedInvoice || (c.invoices && c.invoices[0]) || null,
          ispName: tenant?.name ?? 'ISP Anda',
          ispPhone: tenant?.phone || tenant?.waPhoneNumber,
          baseUrl,
        });
        return {
          phone: c.phone!,
          message: renderTemplate(customText as string, values),
          customerId: c.id,
          customerName: c.name ?? undefined,
        };
      });

      // Create job and fire-and-forget
      const configError = blastConfigError(blastConfig);
      if (configError) return NextResponse.json({ success: false, error: configError }, { status: 400 });
      try {
        createBlastJob({
          tenantId: user.tenantId,
          staffId: user.id,
          cohort,
          queue,
          config: blastConfig ?? {},
        });
      } catch (err) {
        if (err instanceof BlastBusyError) return NextResponse.json({ success: false, error: err.message }, { status: 409 });
        throw err;
      }

      // Run in background (non-blocking)
      runBlastJob();

      return NextResponse.json({
        success: true,
        message: `Blast dijadwalkan untuk ${customers.length} kontak dengan proteksi anti-ban aktif.`,
        totalTargets: customers.length,
      });
    }

    // ── Template CRUD ──────────────────────────────────────────────
    if (action === 'save_template') {
      if (!title || !content || !type) {
        return NextResponse.json({ success: false, error: 'Judul, tipe, dan konten wajib diisi.' }, { status: 400 });
      }
      let template;
      if (templateId) {
        const owned = await prisma.template.findFirst({ where: { id: templateId, tenantId: user.tenantId }, select: { id: true } });
        if (!owned) return NextResponse.json({ success: false, error: 'Template tidak ditemukan.' }, { status: 404 });
        template = await prisma.template.update({ where: { id: templateId }, data: { title, content, type } });
      } else {
        template = await prisma.template.create({ data: { tenantId: user.tenantId, title, content, type } });
      }
      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, staffId: user.id, action: 'whatsapp_save_template', detail: `Template: ${title}` }
      });
      return NextResponse.json({ success: true, message: 'Template disimpan.', template });
    }

    // ── Send Credentials Manual ─────────────────────────────────────
    if (action === 'send_credentials') {
      const { customerId } = body;
      if (!customerId) {
        return NextResponse.json({ success: false, error: 'ID Pelanggan wajib diisi.' }, { status: 400 });
      }

      const customer = await prisma.customer.findUnique({
        where: { id: customerId, tenantId: user.tenantId },
        include: { package: true, router: true }
      });

      if (!customer || !customer.phone) {
        return NextResponse.json({ success: false, error: 'Pelanggan tidak ditemukan atau tidak memiliki nomor WhatsApp.' }, { status: 400 });
      }

      const msg = `📢 *DETAIL KONEKSI LIGHT.BILL*\n\nHalo Kak *${customer.name}*,\n\nBerikut rincian akun internet PPPoE Anda:\n\n• *Username:* \`${customer.pppoeUser || '-'}\`\n• *Password:* \`${customer.pppoePass || '-'}\`\n• *Paket:* ${customer.package?.name ?? '-'}\n• *Harga:* Rp ${(customer.package?.price || 0).toLocaleString('id-ID')}/bln\n• *Router:* ${customer.router?.name ?? '-'}\n\n_Harap simpan detail akun ini dengan baik untuk konfigurasi router/ONT Anda._\n\nTerima kasih,\n*Light.Bill ISP*`;

      const sent = await sendWhatsAppMessage(customer.phone, msg);
      if (sent) {
        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'whatsapp_send',
            detail: `Kirim kredensial PPPoE ke +${customer.phone} (${customer.name})`
          }
        });
        return NextResponse.json({ success: true, message: 'Detail akun berhasil dikirim via WhatsApp.' });
      } else {
        return NextResponse.json({ success: false, error: 'Gagal mengirim pesan WhatsApp. Pastikan status gateway terhubung.' }, { status: 500 });
      }
    }

    // ── Send Custom Message ─────────────────────────────────────────
    if (action === 'send_custom') {
      const { phone, message: customMsg } = body;
      if (!phone || !customMsg) {
        return NextResponse.json({ success: false, error: 'Nomor telepon dan isi pesan wajib diisi.' }, { status: 400 });
      }

      const sent = await sendWhatsAppMessage(phone, customMsg);
      if (sent) {
        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'whatsapp_send',
            detail: `Kirim pesan kustom ke +${phone}`
          }
        });
        return NextResponse.json({ success: true, message: 'Pesan berhasil dikirim.' });
      } else {
        return NextResponse.json({ success: false, error: 'Gagal mengirim pesan WhatsApp. Pastikan status gateway terhubung.' }, { status: 500 });
      }
    }

    // ── Bot Simulator ──────────────────────────────────────────────
    if (action === 'simulate_message') {
      if (!incomingMessage) {
        return NextResponse.json({ success: false, error: 'Pesan kosong.' }, { status: 400 });
      }

      const senderNum = incomingSender ?? '08123456789';
      const msgText = (incomingMessage as string).trim().toLowerCase();

      let matchedCust = await findCustomerByPhone(senderNum, user.tenantId) as Prisma.CustomerGetPayload<{ include: { package: true } }> | null;
      if (!matchedCust) {
        matchedCust = await prisma.customer.findFirst({ where: { tenantId: user.tenantId }, include: { package: true } });
      }

      const custName = matchedCust?.name ?? 'Pelanggan';
      const pppoeUser = matchedCust?.pppoeUser ?? '-';
      let reply = '';

      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, action: 'whatsapp_bot_received', detail: `Sim: "${incomingMessage}" dari ${custName}` }
      }).catch(() => {});

      if (msgText.includes('!tagihan') || msgText.includes('tagihan') || msgText.includes('invoice')) {
        if (matchedCust) {
          reply = await billReply(matchedCust);
        } else {
          reply = `Nomor Anda belum terdaftar di sistem.`;
        }
      } else if (msgText.includes('!status') || msgText.includes('status')) {
        if (matchedCust) {
          const st = matchedCust.status === 'active' ? '🟢 AKTIF' : matchedCust.status === 'isolir' ? '🔴 ISOLIR' : '⚪ NONAKTIF';
          reply = `📡 *STATUS LAYANAN*\n\nHalo Kak *${custName}*,\n\n• PPPoE: ${pppoeUser}\n• Paket: ${matchedCust.package?.name ?? '-'}\n• Status: ${st}\n• Redaman: ${matchedCust.attenuation ?? '-'} dBm\n\n${matchedCust.status === 'isolir' ? 'Segera bayar tagihan untuk reaktivasi.' : 'Koneksi Anda normal!'}`;
        } else {
          reply = `Nomor Anda belum terdaftar.`;
        }
      } else if (msgText.includes('!gangguan') || msgText.includes('gangguan') || msgText.includes('lapor')) {
        if (matchedCust) {
          const ticket = await prisma.ticket.create({
            data: {
              tenantId: matchedCust.tenantId,
              customerId: matchedCust.id,
              subject: `Gangguan WA Bot: "${(incomingMessage as string).slice(0, 50)}"`,
              category: 'GANGGUAN',
              status: 'OPEN',
              priority: 'NORMAL',
              createdAt: new Date(),
              updatedAt: new Date(),
            }
          });
          reply = `🛠️ *LAPORAN GANGGUAN DITERIMA*\n\nHalo Kak *${custName}*,\n\nTiket #${ticket.id} dibuat!\n• Status: 🟡 OPEN\n\nTeknisi kami segera menghubungi Anda.`;
        } else {
          reply = `Nomor tidak terdaftar. Tiket tidak bisa dibuat.`;
        }
      } else if (msgText.includes('!voucher') || msgText === 'beli voucher' || msgText === 'voucher') {
        try {
          const pkgs = await prisma.package.findMany({
            where: { tenantId: user.tenantId, type: 'hotspot', isActive: true },
            orderBy: { price: 'asc' }
          });
          
          if (pkgs.length === 0) {
            reply = `🎟️ *VOUCHER HOTSPOT*\n\nMohon maaf, saat ini belum ada paket voucher hotspot aktif yang terdaftar di sistem.`;
          } else {
            let listStr = '';
            pkgs.forEach((p, idx: number) => {
              listStr += `*[${idx + 1}]* ${p.name} — *Rp ${p.price.toLocaleString('id-ID')}* (${p.validDays} Hari)\n`;
            });
            
            reply = `🎟️ *BELI VOUCHER HOTSPOT LIGHT.BILL*\n\nSilakan pilih paket voucher hotspot di bawah ini:\n\n${listStr}\nKetik *!beli [nomor]* untuk membeli voucher via QRIS/VA otomatis secara instan.\n\n*Contoh:* \`!beli 2\``;
          }
        } catch (err) {
          reply = `Gagal memuat paket hotspot: ${errorMessage(err)}`;
        }
      } else if (msgText.startsWith('!beli ') || msgText.startsWith('beli ')) {
        const parts = msgText.split(' ');
        const idx = parseInt(parts[1]) - 1;
        
        try {
          const pkgs = await prisma.package.findMany({
            where: { tenantId: user.tenantId, type: 'hotspot', isActive: true },
            orderBy: { price: 'asc' }
          });
          
          if (isNaN(idx) || idx < 0 || idx >= pkgs.length) {
            reply = `❌ Nomor paket tidak valid. Ketik *!voucher* untuk melihat daftar paket hotspot yang tersedia.`;
          } else {
            const chosenPkg = pkgs[idx];
            const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId } });
            const router = await prisma.router.findFirst({ where: { tenantId: tenant?.id } });
            
            if (!tenant || !router) {
              reply = `❌ Konfigurasi ISP belum lengkap. Hubungi admin.`;
            } else {
              const cleanPhone = senderNum.replace(/\D/g, '');
              
              let customer = await prisma.customer.findFirst({
                where: { tenantId: tenant.id, pppoeUser: `hotspot-${cleanPhone}` }
              });
              if (!customer) {
                customer = await prisma.customer.create({
                  data: {
                    tenantId: tenant.id,
                    routerId: router.id,
                    packageId: chosenPkg.id,
                    name: `Pelanggan Hotspot (${cleanPhone})`,
                    pppoeUser: `hotspot-${cleanPhone}`,
                    pppoePass: generatePppoePassword(),
                    status: 'active',
                    phone: cleanPhone
                  }
                });
              }

              const currentMonth = periodOf(zonedParts(new Date()));
              const uniqueOrderId = `HOT-${randomUUID()}`;

              const invoice = await prisma.invoice.create({
                data: {
                  tenantId: tenant.id,
                  customerId: customer.id,
                  period: currentMonth,
                  amount: chosenPkg.price,
                  status: 'terbit',
                  dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
                  notes: `HOTSPOT_VOUCHER:${chosenPkg.id}:${cleanPhone}:${router.id}`
                }
              });

              let payUrl = '';
              
              if (tenant.paymentGateway === 'midtrans' && tenant.midtransServerKey) {
                const authHeader = Buffer.from(tenant.midtransServerKey + ':').toString('base64');
                const midtransUrl = tenant.midtransIsProduction
                  ? 'https://app.midtrans.com/snap/v1/transactions'
                  : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

                const response = await fetch(midtransUrl, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Authorization': `Basic ${authHeader}`
                  },
                  body: JSON.stringify({
                    transaction_details: { order_id: uniqueOrderId, gross_amount: invoice.amount },
                    customer_details: { first_name: customer.name, phone: cleanPhone },
                    item_details: [{ id: invoice.id, price: invoice.amount, quantity: 1, name: `Voucher Hotspot ${chosenPkg.name}` }]
                  })
                });

                const data = await response.json();
                if (response.ok && data.redirect_url) {
                  payUrl = data.redirect_url;
                  await prisma.invoice.update({
                    where: { id: invoice.id },
                    data: { paymentUrl: payUrl, paymentToken: data.token, externalId: uniqueOrderId }
                  });
                }
              } else if (tenant.paymentGateway === 'xendit' && tenant.xenditApiKey) {
                const authHeader = Buffer.from(tenant.xenditApiKey + ':').toString('base64');
                const response = await fetch('https://api.xendit.co/v2/invoices', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Basic ${authHeader}`
                  },
                  body: JSON.stringify({
                    external_id: uniqueOrderId,
                    amount: invoice.amount,
                    description: `Voucher Hotspot: ${chosenPkg.name}`,
                    customer: { given_names: customer.name, mobile_number: cleanPhone }
                  })
                });

                const data = await response.json();
                if (response.ok && data.invoice_url) {
                  payUrl = data.invoice_url;
                  await prisma.invoice.update({
                    where: { id: invoice.id },
                    data: { paymentUrl: payUrl, paymentToken: data.id, externalId: uniqueOrderId }
                  });
                }
              }

              if (payUrl) {
                reply = `🛒 *PEMBELIAN VOUCHER HOTSPOT*\n\n• *Paket:* ${chosenPkg.name}\n• *Harga:* Rp ${chosenPkg.price.toLocaleString('id-ID')}\n• *Durasi:* ${chosenPkg.validDays} Hari\n\nSilakan klik link pembayaran aman di bawah ini untuk membayar via QRIS/VA:\n\n🔗 *Link Bayar:* ${payUrl}\n\n_Setelah pembayaran Anda diverifikasi sukses oleh sistem, kode voucher hotspot Anda akan langsung dikirim otomatis ke nomor WhatsApp ini!_`;
              } else {
                reply = `❌ Gagal menghubungi gerbang pembayaran online. Pastikan konfigurasi gerbang pembayaran tenant aktif dan valid.`;
              }
            }
          }
        } catch (err) {
          reply = `❌ Terjadi kesalahan: ${errorMessage(err)}`;
        }
      } else {
        reply = `🤖 *ASISTEN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\nKetik perintah berikut:\n• *!tagihan* — Info tagihan\n• *!status* — Status koneksi\n• *!gangguan* — Laporan gangguan\n• *!voucher* — Beli voucher hotspot otomatis via QRIS/VA\n\n_Bot aktif 24 jam._`;
      }

      await prisma.activityLog.create({
        data: { tenantId: user.tenantId, action: 'whatsapp_bot_replied', detail: `Bot → ${custName}: "${reply.slice(0, 50)}"` }
      }).catch(() => {});

      return NextResponse.json({ success: true, reply, matchedCustomer: matchedCust });
    }

    return NextResponse.json({ success: false, error: 'Action tidak dikenal.' }, { status: 400 });
  } catch (error) {
    console.error('[WA API]', error);
    return serverError(error, 'api/whatsapp');
  }
}
