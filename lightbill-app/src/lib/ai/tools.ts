/**
 * The only things the WhatsApp agent can do. Every tool is bound to ONE
 * customer by the server (from the sender's number); no tool takes a customer
 * or ISP id from the model, so a message cannot make the agent read or act on
 * anyone else's data. Money comes from the same code as checkout
 * (invoiceTotal, PAYABLE_STATUSES); the model only passes the result on.
 */
import { formatMoney } from '@/lib/money';
import { intlLocale, type Language } from '@/lib/i18n';
import prisma from '@/lib/prisma';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { notVoucherOrderWhere } from '@/lib/hotspot-customer';
import { classifyOnt, type OntLevel } from '@/lib/olt/classify';
import { ticketCode } from '@/lib/codes';
import { getRouterClient } from '@/lib/mikrotik';
import { rateLimitShared } from '@/lib/rate-limit';
import { activeIncidentsForCustomer } from '@/lib/network-incidents';
import { alertNewTicket } from '@/lib/staff-alerts';
import type { AiToolSpec } from './provider';

export interface ToolContext {
  tenantId: string;
  customerId: string;
  /** The ISP's timezone. */
  timezone: string;
  currency: string;
  /** Language of the ISP's messages: amounts and dates are written for it. */
  language?: Language;
  /** Public base URL of this ISP's Light.Bill (portal and invoice pages). */
  baseUrl: string;
  paymentGateway: string;
  /** Filled by cek_modem; buat_tiket attaches it so staff do not re-ask the customer. */
  diagnosis?: string;
}

export interface ToolOutcome {
  result: string;
  handoff?: { summary: string };
}

const day = (d: Date, tz: string, lang: Language = 'id') => d.toLocaleDateString(intlLocale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz });
const json = (v: unknown) => JSON.stringify(v);

export const TOOL_SPECS: AiToolSpec[] = [
  {
    name: 'lihat_profil',
    description: 'Data pelanggan yang sedang chat: nama, paket, kecepatan, dan status layanan (aktif atau terisolir).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'lihat_tagihan',
    description: 'Tagihan pelanggan: yang belum dibayar (periode, total yang harus dibayar, jatuh tempo) dan tiga pembayaran terakhir.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'buat_link_bayar',
    description: 'Membuat tautan pembayaran untuk satu tagihan yang belum dibayar. Isi periode (contoh 2026-12) bila pelanggan punya lebih dari satu tagihan.',
    parameters: { type: 'object', properties: { periode: { type: 'string', description: 'Periode tagihan, format YYYY-MM' } } },
  },
  {
    name: 'cek_gangguan_area',
    description: 'Memeriksa apakah ada gangguan jaringan yang sudah dicatat staf di area pelanggan (router, ODC, atau ODP-nya), beserta perkiraan selesai. Pakai bila pelanggan bertanya soal gangguan atau internetnya mati.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'cek_modem',
    description: 'Memeriksa koneksi pelanggan: status modem/ONT (online, redaman lemah, atau mati) dan apakah sesi internetnya sedang tersambung di router. Pakai bila pelanggan melapor internet lambat atau mati.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'buat_tiket',
    description: 'Membuat tiket gangguan atau permintaan agar teknisi/admin menindaklanjuti. Bila pelanggan sudah punya tiket yang masih berjalan, pesan baru ditambahkan ke tiket itu (tidak dibuat ganda).',
    parameters: {
      type: 'object',
      properties: {
        subjek: { type: 'string', description: 'Judul singkat masalah' },
        keterangan: { type: 'string', description: 'Penjelasan masalah dari pelanggan' },
        kategori: { type: 'string', enum: ['GANGGUAN', 'TAGIHAN', 'MUTASI', 'GANTI_PASSWORD', 'LAINNYA'] },
      },
      required: ['subjek', 'keterangan'],
    },
  },
  {
    name: 'status_tiket',
    description: 'Status tiket terakhir pelanggan: judul, status, teknisi yang menangani, dan kapan diperbarui.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'serahkan_ke_staf',
    description: 'Mengalihkan percakapan ke staf (admin, kasir, atau teknisi). Pakai bila pelanggan memintanya, marah, atau masalahnya di luar kemampuanmu.',
    parameters: { type: 'object', properties: { ringkasan: { type: 'string', description: 'Ringkasan masalah pelanggan untuk staf, satu atau dua kalimat' } }, required: ['ringkasan'] },
  },
];

export async function runTool(ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case 'lihat_profil': {
      const c = await prisma.customer.findFirst({ where: { id: ctx.customerId, tenantId: ctx.tenantId }, include: { package: true } });
      if (!c) return { result: json({ error: 'Data pelanggan tidak ditemukan.' }) };
      return {
        result: json({
          nama: c.name,
          paket: c.package?.name ?? null,
          kecepatan: c.package?.speed ?? null,
          status_layanan: c.status === 'active' ? 'aktif' : c.status === 'isolir' ? 'terisolir (biasanya karena tagihan belum dibayar)' : 'nonaktif',
        }),
      };
    }

    case 'lihat_tagihan': {
      const unpaid = await prisma.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: { in: [...PAYABLE_STATUSES] }, ...notVoucherOrderWhere },
        orderBy: { period: 'asc' },
      });
      const paid = await prisma.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: 'lunas' },
        orderBy: { period: 'desc' },
        take: 3,
      });
      return {
        result: json({
          belum_dibayar: unpaid.map((i) => ({ periode: i.period, total: formatMoney(invoiceTotal(i), ctx.currency, ctx.language), jatuh_tempo: day(i.dueDate, ctx.timezone, ctx.language), status: i.status === 'jatuh_tempo' ? 'lewat jatuh tempo' : 'belum jatuh tempo' })),
          pembayaran_terakhir: paid.map((i) => ({ periode: i.period, total: formatMoney(invoiceTotal(i), ctx.currency, ctx.language), dibayar: i.paidDate ? day(i.paidDate, ctx.timezone, ctx.language) : null })),
        }),
      };
    }

    case 'buat_link_bayar': {
      if (ctx.paymentGateway === 'none') {
        return { result: json({ error: 'Pembayaran online belum diaktifkan ISP. Arahkan pelanggan membayar manual atau hubungi staf.' }) };
      }
      const unpaid = await prisma.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: { in: [...PAYABLE_STATUSES] }, ...notVoucherOrderWhere },
        orderBy: { period: 'asc' },
      });
      if (unpaid.length === 0) return { result: json({ error: 'Tidak ada tagihan yang perlu dibayar.' }) };
      const wanted = typeof args.periode === 'string' ? args.periode.trim() : '';
      const invoice = wanted ? unpaid.find((i) => i.period === wanted) : unpaid.length === 1 ? unpaid[0] : undefined;
      if (!invoice) {
        return {
          result: json({
            error: wanted ? `Tidak ada tagihan belum dibayar untuk periode ${wanted}.` : 'Ada lebih dari satu tagihan; tanyakan periode mana yang mau dibayar.',
            pilihan: unpaid.map((i) => ({ periode: i.period, total: formatMoney(invoiceTotal(i), ctx.currency, ctx.language) })),
          }),
        };
      }
      return { result: json({ periode: invoice.period, total: formatMoney(invoiceTotal(invoice), ctx.currency, ctx.language), link_bayar: `${ctx.baseUrl}/invoice/${invoice.id}`, catatan: 'Di halaman ini pelanggan memilih metode bayar (VA, QRIS, dll). Setelah bayar, tagihan lunas otomatis.' }) };
    }

    case 'cek_gangguan_area': return cekGangguanArea(ctx);
    case 'cek_modem': return cekModem(ctx);
    case 'buat_tiket': return buatTiket(ctx, args);
    case 'status_tiket': return statusTiket(ctx);

    case 'serahkan_ke_staf': {
      const summary = typeof args.ringkasan === 'string' ? args.ringkasan.trim().slice(0, 500) : '';
      return { result: json({ ok: true, catatan: 'Percakapan diteruskan ke staf. Beri tahu pelanggan bahwa staf akan membalas di sini.' }), handoff: { summary: summary || 'Pelanggan meminta bantuan staf.' } };
    }

    default:
      return { result: json({ error: `Alat tidak dikenal: ${name}` }) };
  }
}

const LEVEL_TEXT: Record<OntLevel, string> = {
  online: 'normal',
  warning: 'sinyal lemah (redaman mulai tinggi)',
  critical: 'sinyal sangat lemah (redaman kritis)',
  offline: 'mati atau tidak terdeteksi',
};
const TICKET_CATEGORIES = ['GANGGUAN', 'TAGIHAN', 'MUTASI', 'GANTI_PASSWORD', 'LAINNYA'];
const OPEN_TICKET = ['OPEN', 'IN_PROGRESS', 'PENDING'];
const TICKET_STATUS: Record<string, string> = { OPEN: 'menunggu ditangani', IN_PROGRESS: 'sedang dikerjakan', PENDING: 'menunggu informasi', RESOLVED: 'selesai', CLOSED: 'ditutup' };

/** Live session checks reach out to a router, so they are capped per customer. */
const LIVE_CHECKS = 3;
const LIVE_WINDOW = 10 * 60_000;

async function cekModem(ctx: ToolContext): Promise<ToolOutcome> {
  const customer = await prisma.customer.findFirst({
    where: { id: ctx.customerId, tenantId: ctx.tenantId },
    include: { router: true, ontDevice: true },
  });
  if (!customer) return { result: json({ error: 'Data pelanggan tidak ditemukan.' }) };

  const out: Record<string, unknown> = {};
  const notes: string[] = [];

  const ont = customer.ontDevice;
  if (ont) {
    const tenant = await prisma.tenant.findUnique({ where: { id: ctx.tenantId }, select: { oltAlertThresholdWarn: true, oltAlertThresholdCrit: true } });
    const level = classifyOnt(ont.status, ont.rxPower, tenant?.oltAlertThresholdWarn ?? -26, tenant?.oltAlertThresholdCrit ?? -28);
    out.modem = { kondisi: LEVEL_TEXT[level], diperiksa: ont.lastPolled ? ont.lastPolled.toLocaleString(intlLocale(ctx.language ?? 'id'), { timeZone: ctx.timezone }) : 'belum pernah' };
    notes.push(`ONT ${LEVEL_TEXT[level]}${ont.rxPower !== null ? ` (rx ${ont.rxPower} dBm)` : ''}`);
  } else {
    out.modem = { kondisi: 'tidak terpantau', catatan: 'Modem pelanggan ini tidak terhubung ke pemantauan OLT, jadi kondisinya tidak bisa dilihat dari sini.' };
  }

  if (customer.pppoeUser) {
    const gate = await rateLimitShared(`ai-modem:${customer.id}`, LIVE_CHECKS, LIVE_WINDOW);
    if (!gate.success) {
      out.sesi_internet = { catatan: 'Pemeriksaan langsung baru saja dilakukan; pakai hasil sebelumnya atau serahkan ke staf.' };
    } else {
      try {
        const active = await getRouterClient(customer.router).getPPPoEActiveConnections();
        const session = active.find((a) => a.name === customer.pppoeUser);
        out.sesi_internet = session ? { tersambung: true, lama_tersambung: session.uptime } : { tersambung: false };
        notes.push(session ? 'sesi PPPoE tersambung' : 'sesi PPPoE tidak aktif di router');
      } catch {
        out.sesi_internet = { catatan: 'Router tidak bisa dihubungi saat ini, jadi sesi internet belum bisa dipastikan.' };
        notes.push('router tidak dapat dihubungi');
      }
    }
  } else {
    out.sesi_internet = { catatan: 'Pelanggan belum punya akun PPPoE.' };
  }
  if (customer.status === 'isolir') {
    out.layanan = 'terisolir karena tagihan; internet mati sampai tagihan dibayar';
    notes.push('layanan terisolir');
    // The router may disagree with the bill records; say so instead of insisting.
    if ((out.sesi_internet as { tersambung?: boolean } | undefined)?.tersambung) {
      out.catatan = 'Sesi internet pelanggan masih tersambung di router, padahal tercatat terisolir. Jangan memastikan internetnya mati karena tagihan; bila pelanggan melapor gangguan, buat tiket atau serahkan ke staf.';
      notes.push('tercatat isolir tetapi sesi masih tersambung: periksa sinkronisasi router');
    }
  }
  ctx.diagnosis = notes.join('; ');
  return { result: json(out) };
}

async function buatTiket(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const subjek = typeof args.subjek === 'string' ? args.subjek.trim().slice(0, 120) : '';
  const keterangan = typeof args.keterangan === 'string' ? args.keterangan.trim().slice(0, 1000) : '';
  if (!subjek || !keterangan) return { result: json({ error: 'Subjek dan keterangan wajib diisi.' }) };
  const category = typeof args.kategori === 'string' && TICKET_CATEGORIES.includes(args.kategori) ? args.kategori : 'GANGGUAN';
  const message = ctx.diagnosis ? `${keterangan}\n\n[Pemeriksaan otomatis] ${ctx.diagnosis}` : keterangan;

  const existing = await prisma.ticket.findFirst({
    where: { tenantId: ctx.tenantId, customerId: ctx.customerId, category, status: { in: OPEN_TICKET } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) {
    await prisma.ticketMessage.create({ data: { ticketId: existing.id, sender: 'customer', message } });
    await prisma.ticket.update({ where: { id: existing.id }, data: { updatedAt: new Date() } });
    return { result: json({ ok: true, tiket: ticketCode(existing.id), catatan: 'Pelanggan sudah punya tiket yang masih berjalan; laporan ini ditambahkan ke tiket itu.', status: TICKET_STATUS[existing.status] }) };
  }
  const ticket = await prisma.ticket.create({
    data: { tenantId: ctx.tenantId, customerId: ctx.customerId, subject: subjek, category, messages: { create: { sender: 'customer', message } } },
  });
  void alertNewTicket(ticket.id);
  await prisma.activityLog.create({ data: { tenantId: ctx.tenantId, action: 'ai_agent_ticket', detail: `Tiket ${ticketCode(ticket.id)} dibuat agen AI untuk pelanggan ${ctx.customerId}` } }).catch(() => {});
  return { result: json({ ok: true, tiket: ticketCode(ticket.id), catatan: 'Tiket dibuat; teknisi atau admin akan menindaklanjuti.' }) };
}

async function statusTiket(ctx: ToolContext): Promise<ToolOutcome> {
  const t = await prisma.ticket.findFirst({
    where: { tenantId: ctx.tenantId, customerId: ctx.customerId },
    orderBy: { createdAt: 'desc' },
    include: { staff: { select: { name: true } } },
  });
  if (!t) return { result: json({ error: 'Pelanggan belum pernah membuat tiket.' }) };
  return { result: json({ tiket: ticketCode(t.id), judul: t.subject, status: TICKET_STATUS[t.status] ?? t.status, ditangani_oleh: t.staff?.name ?? 'belum ada', diperbarui: day(t.updatedAt, ctx.timezone, ctx.language) }) };
}

const clock = (d: Date, tz: string, lang: Language = 'id') => d.toLocaleString(intlLocale(lang), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz });

async function cekGangguanArea(ctx: ToolContext): Promise<ToolOutcome> {
  const incidents = await activeIncidentsForCustomer(ctx.tenantId, ctx.customerId);
  if (incidents.length === 0) {
    return {
      result: json({
        gangguan_tercatat: false,
        catatan: 'Tidak ada gangguan area yang dicatat staf. Ini BUKAN jaminan jaringan normal: gangguan baru bisa belum tercatat. Jangan menyatakan tidak ada gangguan; lanjutkan dengan cek_modem.',
      }),
    };
  }
  const now = Date.now();
  const list = incidents.map((i) => ({
    judul: i.title,
    cakupan: i.scope === 'router' ? `jaringan ${i.router?.name ?? ''}`.trim() : i.scope === 'odc' ? `area ODC ${i.odc?.name ?? ''}`.trim() : `area ODP ${i.odp?.name ?? ''}`.trim(),
    sejak: clock(i.startedAt, ctx.timezone, ctx.language),
    keterangan: i.description,
    perkiraan_selesai: !i.estimatedEnd ? 'belum ada perkiraan' : i.estimatedEnd.getTime() < now ? `sudah lewat dari perkiraan (${clock(i.estimatedEnd, ctx.timezone, ctx.language)}); sedang ditangani` : clock(i.estimatedEnd, ctx.timezone, ctx.language),
  }));
  ctx.diagnosis = [ctx.diagnosis, `gangguan area tercatat: ${incidents.map((i) => i.title).join('; ')}`].filter(Boolean).join('; ');
  return { result: json({ gangguan_tercatat: true, gangguan: list, catatan: 'Pelanggan berada di area terdampak. Sampaikan perkiraan selesai apa adanya; tidak perlu membuat tiket baru kecuali pelanggan memintanya.' }) };
}
