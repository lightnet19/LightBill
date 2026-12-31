/** Every ISP keeps its own calendar, wherever in the world it is. */
import fs from 'fs';
import path from 'path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { addDays, endOfZonedDay, isTimezone, parseDay, parseDeadline, startOfZonedDay, zonedParts } from '@/lib/time';
import { tenantZone } from '@/lib/tenant-zone';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';
import { TEST_CRON_SECRET } from './setup/constants';
import * as cronInvoices from '@/app/api/cron/invoices/route';
import * as customers from '@/app/api/customers/route';
import * as expenses from '@/app/api/expenses/route';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';
import * as tenantRoute from '@/app/api/tenant/route';

const ISPS = { 'wz-ny': 'America/New_York', 'wz-ki': 'Pacific/Kiritimati', 'wz-id': null } as const;
type Isp = keyof typeof ISPS;
const ids = Object.keys(ISPS) as Isp[];
const clean = () => prisma.tenant.deleteMany({ where: { id: { in: ids } } });
const token = (id: Isp) => signToken({ id: `${id}-s`, username: `${id}-s`, role: 'owner', tenantId: id, type: 'staff' }, '1h');
const customer = (id: Isp, over = {}) => prisma.customer.create({
  data: { id: `${id}-c`, tenantId: id, routerId: `${id}-r`, packageId: `${id}-p`, name: 'c', status: 'active', paymentType: 'prabayar', ...over },
});

beforeEach(async () => {
  await clean();
  for (const id of ids) {
    await prisma.tenant.create({ data: { id, name: id, slug: id, timezone: ISPS[id] } });
    await prisma.staff.create({ data: { id: `${id}-s`, tenantId: id, name: 's', username: `${id}-s`, passwordHash: 'x', role: 'owner' } });
    await prisma.router.create({ data: { id: `${id}-r`, tenantId: id, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
    await prisma.package.create({ data: { id: `${id}-p`, tenantId: id, name: 'P', price: 100000, speed: '1M/1M', profileName: 'p' } });
  }
});
afterEach(() => vi.useRealTimers());
afterAll(clean);

describe('calendar days', () => {
  it('begin, end and are typed on their own date in every timezone', () => {
    const wrong: string[] = [];
    const zones = Intl.supportedValuesOf('timeZone');
    expect(zones.length).toBeGreaterThan(400);
    const text = (p: { year: number; month: number; day: number }) => `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    for (const tz of zones) {
      let p = { year: 2026, month: 1, day: 1 };
      for (let i = 0; i < 365; i++, p = addDays(p, 1)) {
        const start = startOfZonedDay(p, tz);
        const end = endOfZonedDay(p, tz);
        const day = text(p);
        const ok = text(zonedParts(start, tz)) === day && text(zonedParts(end, tz)) === day
          && text(zonedParts(new Date(start.getTime() - 1), tz)) === text(addDays(p, -1))
          && text(zonedParts(new Date(end.getTime() + 1), tz)) === text(addDays(p, 1))
          && text(zonedParts(parseDay(day, tz)!, tz)) === day && parseDeadline(day, tz)!.getTime() === end.getTime();
        if (!ok) wrong.push(`${tz} ${day}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('accept timezone names only', () => {
    for (const tz of ['Asia/Jakarta', 'America/Argentina/Buenos_Aires', 'UTC']) expect(isTimezone(tz)).toBe(true);
    for (const tz of ['+07:00', 'Foo/Bar', '', null, 7]) expect(isTimezone(tz)).toBe(false);
  });
});

it('one run of the billing job uses the calendar of each ISP', async () => {
  // In the past, so that the job isolates nobody else in the shared database.
  for (const id of ids) await customer(id, { billingMode: 'FIXED_DATE', billingDayFixed: 10, activatedAt: new Date('2020-01-05T12:00:00Z'), installDate: new Date('2020-01-05T12:00:00Z') });
  const run = async (at: string) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });
    await prisma.cronLock.deleteMany();
    const r = await call(cronInvoices.POST, '/x', { method: 'POST', headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } });
    expect(r.status).toBe(200);
    vi.useRealTimers();
    return (await prisma.invoice.findMany({ where: { tenantId: { in: ids } }, orderBy: { tenantId: 'asc' } })).map((i) => [i.tenantId, i.dueDate.toISOString()]);
  };
  // 9 March 11:00 UTC: the 10th has begun on Kiritimati only.
  const ki = ['wz-ki', '2020-03-13T09:59:59.999Z'];
  expect(await run('2020-03-09T11:00:00Z')).toEqual([ki]);
  // 10 March 02:00 UTC: 09:00 in Jakarta, still the 9th in New York.
  const id = ['wz-id', '2020-03-13T16:59:59.999Z'];
  expect(await run('2020-03-10T02:00:00Z')).toEqual([id, ki]);
  // 10 March 16:00 UTC: noon in New York, already in daylight saving time.
  expect(await run('2020-03-10T16:00:00Z')).toEqual([id, ki, ['wz-ny', '2020-03-14T03:59:59.999Z']]);
  await prisma.cronLock.deleteMany();
  await prisma.invoice.deleteMany({ where: { period: { startsWith: '2020-' } } });
});

it.each(ids)('%s: typed dates keep their day', async (id) => {
  const tz = await tenantZone(id);
  expect(tz).toBe(ISPS[id] ?? 'Asia/Jakarta');
  const c = await call(customers.POST, '/x', { token: await token(id), body: { name: 'Baru', phone: '081234500099', packageId: `${id}-p`, routerId: `${id}-r`, status: 'active', activatedAt: '2031-03-10', installDate: '2031-03-10' } });
  expect(c.status).toBeLessThan(300);
  const saved = await prisma.customer.findFirstOrThrow({ where: { tenantId: id } });
  expect([zonedParts(saved.activatedAt!, tz).day, zonedParts(saved.installDate, tz).day]).toEqual([10, 10]);
  await call(expenses.POST, '/x', { token: await token(id), body: { category: 'Listrik', amount: 1000, date: '2031-03-01' } });
  expect(zonedParts((await prisma.expense.findFirstOrThrow({ where: { tenantId: id } })).date, tz)).toEqual({ year: 2031, month: 3, day: 1 });
});

describe('the setting', () => {
  const put = async (id: Isp, body: object) => call(tenantRoute.PUT, '/x', { method: 'PUT', token: await token(id), body });

  it('defaults to WIB, and saving the form leaves it so', async () => {
    expect((await call(tenantRoute.GET, '/x', { token: await token('wz-id') })).json.timezone).toBe('Asia/Jakarta');
    expect((await put('wz-id', { name: 'x', timezone: 'Asia/Jakarta' })).status).toBe(200);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: 'wz-id' } })).timezone).toBeNull();
  });

  it('refuses what is not a timezone', async () => {
    for (const timezone of ['+07:00', 'Foo/Bar', '', null]) expect((await put('wz-id', { timezone })).status).toBe(400);
  });

  it.each(['Asia/Makassar', 'America/New_York', 'Pacific/Kiritimati', 'Pacific/Honolulu'])('moving to %s keeps every calendar date', async (to) => {
    const from = 'Asia/Jakarta';
    await customer('wz-id', { activatedAt: parseDay('2031-01-31', from), installDate: parseDay('2031-01-31', from), gracePeriodUntil: parseDeadline('2031-05-22', from) });
    const days = ['2031-05-19', '2031-05-20', '2031-05-21'];
    for (const [i, d] of days.entries()) await prisma.invoice.create({ data: { id: `wz-i${i}`, tenantId: 'wz-id', customerId: 'wz-id-c', period: `2031-0${i + 1}`, amount: 1, status: 'terbit', dueDate: parseDeadline(d, from)! } });
    const voucherDue = new Date('2031-05-20T03:00:00Z');
    await prisma.invoice.create({ data: { id: 'wz-i9', tenantId: 'wz-id', customerId: 'wz-id-c', period: '2031-09', amount: 1, status: 'terbit', dueDate: voucherDue } });

    expect((await put('wz-id', { timezone: to })).status).toBe(200);
    expect(await tenantZone('wz-id')).toBe(to);
    const due = (await prisma.invoice.findMany({ where: { tenantId: 'wz-id' }, orderBy: { id: 'asc' } })).map((i) => i.dueDate);
    expect(due).toEqual([...days.map((d) => parseDeadline(d, to)), voucherDue]);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: 'wz-id-c' } });
    expect(zonedParts(c.activatedAt!, to)).toEqual({ year: 2031, month: 1, day: 31 });
    expect(zonedParts(c.installDate, to)).toEqual({ year: 2031, month: 1, day: 31 });
    expect(c.gracePeriodUntil).toEqual(parseDeadline('2031-05-22', to));
    const page = await call(publicInvoice.GET, '/x', { params: { id: 'wz-i1' } });
    expect(page.json.tenant.timezone).toBe(to);
  });
});

it('no calculation falls back to the zone of the server', () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f.name) && fs.readFileSync(p, 'utf8').includes('appTimezone(')) found.push(path.relative('src', p));
    }
  };
  walk('src');
  // The engine starts with it until the ISP's settings are loaded.
  expect(found.sort()).toEqual(['app/layout.tsx', 'lib/isp-zone.ts', 'lib/tenant-zone.ts', 'lib/time.ts', 'lib/whatsapp-engine.ts']);
});
