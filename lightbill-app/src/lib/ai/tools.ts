/**
 * The only things the WhatsApp agent can do. Every tool is bound to ONE
 * customer by the server (from the sender's number); no tool takes a customer
 * or ISP id from the model, so a message cannot make the agent read or act on
 * anyone else's data. Money comes from the same code as checkout
 * (invoiceTotal, PAYABLE_STATUSES); the model only passes the result on.
 */
import prisma from '@/lib/prisma';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { appTimezone } from '@/lib/time';
import type { AiToolSpec } from './provider';

export interface ToolContext {
  tenantId: string;
  customerId: string;
  /** Public base URL of this ISP's Light.Bill (portal and invoice pages). */
  baseUrl: string;
  paymentGateway: string;
}

export interface ToolOutcome {
  result: string;
  handoff?: { summary: string };
}

const rp = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;
const day = (d: Date) => d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: appTimezone() });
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
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: { in: [...PAYABLE_STATUSES] } },
        orderBy: { period: 'asc' },
      });
      const paid = await prisma.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: 'lunas' },
        orderBy: { period: 'desc' },
        take: 3,
      });
      return {
        result: json({
          belum_dibayar: unpaid.map((i) => ({ periode: i.period, total: rp(invoiceTotal(i)), jatuh_tempo: day(i.dueDate), status: i.status === 'jatuh_tempo' ? 'lewat jatuh tempo' : 'belum jatuh tempo' })),
          pembayaran_terakhir: paid.map((i) => ({ periode: i.period, total: rp(invoiceTotal(i)), dibayar: i.paidDate ? day(i.paidDate) : null })),
        }),
      };
    }

    case 'buat_link_bayar': {
      if (ctx.paymentGateway === 'none') {
        return { result: json({ error: 'Pembayaran online belum diaktifkan ISP. Arahkan pelanggan membayar manual atau hubungi staf.' }) };
      }
      const unpaid = await prisma.invoice.findMany({
        where: { tenantId: ctx.tenantId, customerId: ctx.customerId, status: { in: [...PAYABLE_STATUSES] } },
        orderBy: { period: 'asc' },
      });
      if (unpaid.length === 0) return { result: json({ error: 'Tidak ada tagihan yang perlu dibayar.' }) };
      const wanted = typeof args.periode === 'string' ? args.periode.trim() : '';
      const invoice = wanted ? unpaid.find((i) => i.period === wanted) : unpaid.length === 1 ? unpaid[0] : undefined;
      if (!invoice) {
        return {
          result: json({
            error: wanted ? `Tidak ada tagihan belum dibayar untuk periode ${wanted}.` : 'Ada lebih dari satu tagihan; tanyakan periode mana yang mau dibayar.',
            pilihan: unpaid.map((i) => ({ periode: i.period, total: rp(invoiceTotal(i)) })),
          }),
        };
      }
      return { result: json({ periode: invoice.period, total: rp(invoiceTotal(invoice)), link_bayar: `${ctx.baseUrl}/invoice/${invoice.id}`, catatan: 'Di halaman ini pelanggan memilih metode bayar (VA, QRIS, dll). Setelah bayar, tagihan lunas otomatis.' }) };
    }

    case 'serahkan_ke_staf': {
      const summary = typeof args.ringkasan === 'string' ? args.ringkasan.trim().slice(0, 500) : '';
      return { result: json({ ok: true, catatan: 'Percakapan diteruskan ke staf. Beri tahu pelanggan bahwa staf akan membalas di sini.' }), handoff: { summary: summary || 'Pelanggan meminta bantuan staf.' } };
    }

    default:
      return { result: json({ error: `Alat tidak dikenal: ${name}` }) };
  }
}
