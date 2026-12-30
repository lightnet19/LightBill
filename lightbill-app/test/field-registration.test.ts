/**
 * Approving a technician's registration creates the customer, the first
 * invoice and the PPPoE account. It must happen once, report a router that
 * did not take the account, and bill in the ISP's time zone.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const notify = vi.hoisted(() => ({ calls: [] as { customerId: string; text: string }[] }));
vi.mock('@/lib/notification-service', () => ({
  sendNotification: vi.fn(async (customerId: string, msg: { text: string }) => { notify.calls.push({ customerId, text: msg.text }); }),
  sendDirectNotification: vi.fn(async () => {}),
}));

const routerSim = vi.hoisted(() => ({
  mode: 'ok' as 'ok' | 'throw' | 'false',
  secrets: [] as { name: string; profile: string }[],
}));
vi.mock('@/lib/mikrotik', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mikrotik')>();
  return {
    ...actual,
    getRouterClient: () => ({
      updatePPPoESecret: async () => false, // no such account yet
      removePPPoEActiveConnection: async () => true,
      createPPPoESecret: async (s: { name: string; profile: string }) => {
        if (routerSim.mode === 'throw') throw new actual.RouterUnavailableError('Router "R" tidak dapat dihubungi: timeout');
        if (routerSim.mode === 'false') return false;
        routerSim.secrets.push({ name: s.name, profile: s.profile });
        return true;
      },
    }),
  };
});

import prisma from '@/lib/prisma';
import { approveRegistration, RegistrationError } from '@/lib/field-registration-service';

const T = 'tenant-fieldreg';
let seq = 0;

async function reset() {
  for (const m of ['incentiveLog', 'payrollProfile', 'activityLog', 'referralReward', 'invoice', 'customerRegistration'] as const) {
    await (prisma[m] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }).deleteMany({ where: { tenantId: T } });
  }
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP Lapangan', slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.10', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Paket 20M', price: 150000, speed: '20M', profileName: 'prof-20m' } });
  await prisma.staff.create({ data: { id: `${T}-admin`, tenantId: T, name: 'Admin', username: `${T}-admin`, passwordHash: 'x', role: 'admin' } });
  await prisma.staff.create({ data: { id: `${T}-tek`, tenantId: T, name: 'Teknisi', username: `${T}-tek`, passwordHash: 'x', role: 'teknisi' } });
}

async function registration(over: Record<string, unknown> = {}) {
  seq++;
  return prisma.customerRegistration.create({
    data: {
      tenantId: T, nameKtp: `Pelanggan ${seq}`, nickname: `plg${seq}`, phone: `0877000${String(seq).padStart(5, '0')}`,
      address: 'Jl. Lapangan', idNumber: `35090000000${String(seq).padStart(5, '0')}`, packageId: `${T}-p`, routerId: `${T}-r`,
      pppoeUser: `plg${seq}-user`, pppoePass: 'S3cret!', submittedBy: `${T}-tek`, ...over,
    },
  });
}

const approve = (id: string) => approveRegistration(id, `${T}-admin`, T);

beforeEach(async () => {
  await reset();
  routerSim.mode = 'ok';
  routerSim.secrets = [];
  notify.calls = [];
});
afterEach(() => vi.useRealTimers());

describe('approveRegistration', () => {
  it('creates the customer, the first invoice and the PPPoE account, then tells the customer', async () => {
    const reg = await registration();
    const res = await approve(reg.id);
    expect(res.customer).toMatchObject({ tenantId: T, pppoeUser: reg.pppoeUser, status: 'active' });
    expect(res.registration).toMatchObject({ status: 'approved', customerId: res.customer.id });
    expect(res.invoice).toMatchObject({ customerId: res.customer.id, status: 'terbit' });
    expect(res.routerProvisioned).toBe(true);
    expect(routerSim.secrets).toEqual([{ name: reg.pppoeUser, profile: 'prof-20m' }]);
    await vi.waitFor(() => expect(notify.calls).toHaveLength(1));
    expect(notify.calls[0].text).toContain('/client/login');
  });

  it('gives staff the text the customer received, with the package and the ISP', async () => {
    const res = await approve((await registration()).id);
    expect(res.activationText).toBe(notify.calls[0].text);
    expect(res.activationText).toContain('*Paket:* Paket 20M (20M)');
    expect(res.activationText).toContain('*ISP Lapangan*');
  });

  it('approves only once, also when two admins click at the same time', async () => {
    const reg = await registration();
    const results = await Promise.allSettled([approve(reg.id), approve(reg.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(RegistrationError);
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(1);
    expect(await prisma.invoice.count({ where: { tenantId: T } })).toBe(1);
    await expect(approve(reg.id)).rejects.toThrow(/sudah diproses/);
  });

  it('refuses a PPPoE username that is already taken and leaves no data behind', async () => {
    const first = await registration({ pppoeUser: 'sama-user' });
    await approve(first.id);
    const second = await registration({ pppoeUser: 'sama-user' });
    await expect(approve(second.id)).rejects.toThrow(RegistrationError);
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(1);
    expect((await prisma.customerRegistration.findUnique({ where: { id: second.id } }))!.status).toBe('pending');
  });

  it.each(['throw', 'false'] as const)('reports a router that did not create the account (%s) and does not tell the customer it is active', async (mode) => {
    routerSim.mode = mode;
    const reg = await registration();
    const res = await approve(reg.id);
    expect(res.routerProvisioned).toBe(false);
    expect(res.routerError).toBeTruthy();
    expect(await prisma.customer.count({ where: { tenantId: T } })).toBe(1);
    await new Promise((r) => setTimeout(r, 20));
    expect(notify.calls).toHaveLength(0);
  });

  it('bills the period of the ISP time zone (WIB), not UTC', async () => {
    // 1 January 2027, 01:30 WIB = 31 December 2026, 18:30 UTC
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:30:00Z'));
    const reg = await registration();
    const res = await approve(reg.id);
    expect(res.invoice!.period).toBe('2027-01');
  });

  it('records the installation incentive once', async () => {
    await prisma.payrollProfile.create({ data: { tenantId: T, staffId: `${T}-tek`, installIncentive: 50000 } });
    const reg = await registration();
    await approve(reg.id);
    const logs = await prisma.incentiveLog.findMany({ where: { tenantId: T, referenceId: reg.id } });
    expect(logs.map((l) => [l.type, l.amount, l.staffId])).toEqual([['INSTALLATION_DONE', 50000, `${T}-tek`]]);
  });
});
