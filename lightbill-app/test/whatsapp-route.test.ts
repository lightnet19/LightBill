/**
 * WhatsApp admin route: templates stay inside their ISP, and blast messages
 * carry each customer's real bill (total incl. tax and fees) or nothing,
 * never made-up amounts, with a portal link that does not come from the
 * request's Host header.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('@/lib/whatsapp-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp-engine')>();
  return { ...actual, runBlastJob: vi.fn(async () => {}) }; // keep the queue, send nothing
});

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { getWaEngine } from '@/lib/whatsapp-engine';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as waApi from '@/app/api/whatsapp/route';
const waEngine = getWaEngine(FX.tenantId);

const OTHER = 'tenant-wa-other';
const C1 = 'cust-wa-billed';
const C2 = 'cust-wa-nobill';

async function reset() {
  waEngine.blastJob = null;
  await prisma.invoice.deleteMany({ where: { customerId: { in: [C1, C2] } } });
  await prisma.customer.deleteMany({ where: { id: { in: [C1, C2] } } });
  await prisma.template.deleteMany({ where: { tenantId: { in: [OTHER, FX.tenantId] }, title: { startsWith: 'WA-T ' } } });
  await prisma.staff.deleteMany({ where: { tenantId: OTHER } });
  await prisma.tenant.upsert({ where: { id: OTHER }, update: {}, create: { id: OTHER, name: 'ISP Lain', slug: OTHER } });
  await prisma.staff.create({ data: { id: `${OTHER}-admin`, tenantId: OTHER, name: 'Admin Lain', username: `${OTHER}-admin`, passwordHash: 'x', role: 'admin' } });
}

const post = async (body: Record<string, unknown>, token?: string, headers?: Record<string, string>) =>
  call(waApi.POST, '/api/whatsapp', { token: token ?? await staffToken('admin'), body, headers });

beforeEach(reset);
afterEach(() => vi.unstubAllEnvs());
afterAll(reset);

describe('templates', () => {
  it('staff of another ISP cannot overwrite a template', async () => {
    const t = await prisma.template.create({ data: { tenantId: FX.tenantId, title: 'WA-T Tagihan', content: 'asli', type: 'reminder' } });
    const other = await signToken({ id: `${OTHER}-admin`, username: 'x', role: 'admin', tenantId: OTHER, type: 'staff' }, '1h');
    const res = await post({ action: 'save_template', templateId: t.id, title: 'WA-T Diubah', content: 'diubah', type: 'reminder' }, other);
    expect(res.status).toBe(404);
    expect((await prisma.template.findUnique({ where: { id: t.id } }))!.content).toBe('asli');
  });

  it('own staff can create and update', async () => {
    const created = await post({ action: 'save_template', title: 'WA-T Baru', content: 'a', type: 'reminder' });
    expect(created.status).toBe(200);
    const id = created.json.template.id;
    expect((await post({ action: 'save_template', templateId: id, title: 'WA-T Baru', content: 'b', type: 'reminder' })).status).toBe(200);
    expect((await prisma.template.findUnique({ where: { id } }))!.content).toBe('b');
  });
});

describe('blast messages', () => {
  beforeEach(async () => {
    await prisma.customer.create({ data: { id: C1, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Tagih', phone: '081211110001', address: 'x', status: 'active' } });
    await prisma.customer.create({ data: { id: C2, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Baru', phone: '081211110002', address: 'x', status: 'active' } });
    await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C1, period: '2031-05', amount: 100000, totalAmount: 113000, status: 'terbit', dueDate: new Date('2031-05-10T00:00:00Z') } });
  });

  const blast = async (headers?: Record<string, string>) => {
    const res = await post({ action: 'send_blast', cohort: 'custom', customCustomerIds: [C1, C2], customText: '{nama}: {tagihan} jatuh tempo {jatuh_tempo}, periode {periode}. {link_portal}' }, undefined, headers);
    expect(res.status).toBe(200);
    return new Map(waEngine.blastJob!.queue.map((q) => [q.customerId, q.message]));
  };

  it('shows the total due incl. tax and fees', async () => {
    expect((await blast()).get(C1)).toContain('Rp 113.000');
  });

  it('never invents an amount or due date for a customer without a bill', async () => {
    const msg = (await blast()).get(C2)!;
    expect(msg).not.toMatch(/150\.000|Juni 2026/);
    expect(msg).toContain('Pelanggan Baru: - jatuh tempo -, periode -.');
  });

  const blastWith = async (customText: string) => {
    const res = await post({ action: 'send_blast', cohort: 'custom', customCustomerIds: [C1, C2], customText });
    expect(res.status).toBe(200);
    return new Map(waEngine.blastJob!.queue.map((q) => [q.customerId, q.message]));
  };

  it('writes the period as month and year, not the system format', async () => {
    const msg = (await blastWith('Periode {periode}')).get(C1)!;
    expect(msg).toBe('Periode Mei 2031');
    expect(msg).not.toContain('2031-05');
  });

  it('fills the ISP name and phone', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { phone: '081399990000' } });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: FX.tenantId } });
    const msg = (await blastWith('{isp_name} / {isp_phone} / {admin_phone}')).get(C1)!;
    expect(msg).toBe(`${tenant.name} / 081399990000 / 081399990000`);
  });

  it('fills the pay link of the latest bill, and "-" when there is none', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://billing.isp.example');
    const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: C1 } });
    const out = await blastWith('{link_bayar}');
    expect(out.get(C1)).toBe(`https://billing.isp.example/invoice/${inv.id}`);
    expect(out.get(C2)).toBe('-');
  });

  it('leaves an unknown placeholder as typed', async () => {
    expect((await blastWith('Halo {tidak_ada}')).get(C1)).toBe('Halo {tidak_ada}');
  });

  it('links the configured app URL, not the Host header of the request', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://billing.isp.example');
    const msg = (await blast({ host: 'evil.example' })).get(C1)!;
    expect(msg).toContain('https://billing.isp.example/client/login');
    expect(msg).not.toContain('evil.example');
  });
});
