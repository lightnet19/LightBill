/**
 * Every blast variable must reach the customer filled in, for every way of
 * choosing the recipients.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';

vi.mock('@/lib/whatsapp-engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp-engine')>()),
  runBlastJob: vi.fn(async () => {}), // keep the queue, send nothing
}));

import prisma from '@/lib/prisma';
import { getWaEngine } from '@/lib/whatsapp-engine';
import { renderTemplate, SAMPLE_VALUES, TEMPLATE_VARIABLES } from '@/lib/template-variables';
import { templateValues } from '@/lib/message-template';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import * as waApi from '@/app/api/whatsapp/route';

const T = 'tenant-vars';
const C = 'cust-vars';
const ALL = TEMPLATE_VARIABLES.map((v) => `${v.code.slice(1, -1)}=${v.code}`).join('\n');
const engine = () => getWaEngine(T);
const token = () => signToken({ id: `${T}-owner`, tenantId: T, role: 'owner', type: 'staff', ver: 0 });
const blast = async (body: Record<string, unknown>) =>
  call(waApi.POST, '/api/whatsapp', { token: await token(), body: { action: 'send_blast', customText: ALL, ...body } });

async function sentValues(): Promise<Record<string, string>> {
  const message = engine().blastJob!.queue[0].message;
  return Object.fromEntries(message.split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
}

async function wipe() {
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.mitra.deleteMany({ where: { tenantId: T } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeAll(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'Net Uji', slug: T, phone: '081200001111', lnbServerUrl: 'https://tagihan.netuji.id' } });
  await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'P', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '10.0.0.1', port: 8728, username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Rumah 20', price: 150000, speed: '20 Mbps', profileName: 'p20' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Siti', phone: '081233334444', status: 'isolir' } });
  for (const [id, period, total, due] of [['vars-old', '2026-10', 160000, '2026-10-10'], ['vars-new', '2026-12', 170000, '2026-12-10']] as const) {
    await prisma.invoice.create({ data: { id, tenantId: T, customerId: C, period, amount: 150000, totalAmount: total, status: 'jatuh_tempo', dueDate: new Date(`${due}T16:00:00Z`) } });
  }
  await prisma.mitra.create({ data: { tenantId: T, name: 'Mitra Jaya', phone: '081255556666' } });
});
afterAll(wipe);
afterEach(() => { engine().blastJob = null; vi.unstubAllEnvs(); });

const EXPECTED = {
  nama: 'Siti', id: C, tagihan: 'Rp 160.000', jatuh_tempo: '10 Oktober 2026', periode: 'Oktober 2026', paket: 'Rumah 20', speed: '20 Mbps',
  link_bayar: 'https://tagihan.netuji.id/invoice/vars-old', link_portal: 'https://tagihan.netuji.id/client/login',
  isp_name: 'Net Uji', isp_phone: '081200001111', admin_phone: '081200001111',
};

describe('every variable in a sent blast', () => {
  it.each([
    ['all', {}],
    ['isolir', {}],
    ['unpaid', {}],
    // The range only contains the newer bill: the oldest one is still what is asked for.
    ['unpaid', { dueDateStart: '2026-12-01', dueDateEnd: '2026-12-31' }],
    ['custom', { customCustomerIds: [C] }],
  ])('is filled for %s %j', async (cohort, extra) => {
    expect((await blast({ cohort, ...extra })).status).toBe(200);
    expect(await sentValues()).toEqual(EXPECTED);
  });

  it('has no bill values for a mitra, and no leftover braces', async () => {
    expect((await blast({ cohort: 'mitra' })).status).toBe(200);
    expect(await sentValues()).toMatchObject({ nama: 'Mitra Jaya', tagihan: '-', periode: '-', jatuh_tempo: '-', link_bayar: '-', paket: '-', speed: '-' });
    expect(engine().blastJob!.queue[0].message).not.toMatch(/[{}]/);
  });
});

describe('how the text is typed', () => {
  const values = { nama: 'Siti', tagihan: 'Rp 160.000' };
  it('accepts capitals, spaces and double braces', () => {
    expect(renderTemplate('{Nama} { NAMA } {{nama}}', values)).toBe('Siti Siti Siti');
  });
  it('does not write "Rp" twice', () => {
    expect(renderTemplate('Rp {tagihan} | *Rp{tagihan}* | rp. {{tagihan}} | {tagihan}', values))
      .toBe('Rp 160.000 | *Rp 160.000* | Rp 160.000 | Rp 160.000');
  });

  it('refuses links that only work on the server itself, in production', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { lnbServerUrl: 'http://localhost:3000' } });
    try {
      vi.stubEnv('NODE_ENV', 'production');
      expect((await blast({ cohort: 'all' })).status).toBe(400);
      expect((await blast({ cohort: 'all', customText: 'Halo {nama}' })).status).toBe(200);
    } finally {
      await prisma.tenant.update({ where: { id: T }, data: { lnbServerUrl: 'https://tagihan.netuji.id' } });
    }
  });
});

describe('the editor', () => {
  it('has a preview value and a real value for every listed variable', () => {
    const real = templateValues({ customerId: 'x', ispName: 'y', timezone: 'Asia/Jakarta', currency: 'IDR', baseUrl: 'https://z' });
    const listed = TEMPLATE_VARIABLES.map((v) => v.code.slice(1, -1)).sort();
    expect(Object.keys(real).sort()).toEqual(listed);
    expect(Object.keys(SAMPLE_VALUES).sort()).toEqual(listed);
  });
});
