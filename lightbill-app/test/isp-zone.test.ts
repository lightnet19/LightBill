/** Dates are the ISP's, whatever timezone the device is set to; phone numbers are found however they are written. */
import fs from 'fs';
import path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { clockTime, dateInputValue, formatDate, manualDueDate } from '@/lib/api';
import { zoned } from '@/lib/isp-zone';
import { parseDeadline } from '@/lib/time';
import { phoneIncludes } from '@/lib/phone-search';
import * as customers from '@/app/api/customers/route';
import * as invoices from '@/app/api/invoices/route';

const T = 'tenant-zone';
const clean = () => prisma.tenant.deleteMany({ where: { id: T } });
beforeAll(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: 'ISP Zona', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 'k', username: `${T}-s`, passwordHash: 'x', role: 'admin' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '1M/1M', profileName: 'p' } });
  for (const [id, phone] of [['a', '081234567001'], ['b', '6281234567002']]) {
    await prisma.customer.create({ data: { id: `${T}-${id}`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: id, phone, address: 'x' } });
    await prisma.invoice.create({ data: { tenantId: T, customerId: `${T}-${id}`, period: '2031-01', amount: 1, dueDate: new Date(), status: 'terbit' } });
  }
});
afterAll(clean);

describe('on a device set to another timezone', () => {
  const deviceZone = process.env.TZ;
  afterEach(() => { if (deviceZone === undefined) delete process.env.TZ; else process.env.TZ = deviceZone; });

  it.each([['Asia/Jakarta', -420], ['Asia/Makassar', -480], ['Asia/Jayapura', -540], ['UTC', 0]])('%s: a deadline keeps its day', (tz, offset) => {
    process.env.TZ = tz;
    expect(new Date().getTimezoneOffset()).toBe(offset);
    const due = parseDeadline('2031-05-20', 'Asia/Jakarta')!;
    expect(formatDate(due)).toBe('20 Mei 2031');
    expect(due.toLocaleDateString('id-ID', zoned())).toBe('20/5/2031');
    // Opening a form and saving it again must not move the date.
    expect(parseDeadline(dateInputValue(due), 'Asia/Jakarta')).toEqual(due);
    expect(clockTime(due)).toContain('20 Mei 2031');
    expect(manualDueDate(new Date('2031-05-19T16:59:00Z'))).toBe('2031-05-20');
    expect(manualDueDate(new Date('2031-05-19T17:00:00Z'))).toBe('2031-05-27');
  });
});

it('pages do not write dates in the timezone of the device', () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.tsx')) {
        fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (/toLocale(Date|Time)String\(/.test(line) && !/zoned\(|timeZone:/.test(line)) found.push(`${p}:${i + 1}`);
        });
      }
    }
  };
  walk(path.join(process.cwd(), 'src'));
  expect(found).toEqual([]);
});

describe('phone numbers in a search box', () => {
  it.each([customers.GET, invoices.GET])('are found in every way of writing them', async (GET) => {
    const token = await signToken({ id: `${T}-s`, username: `${T}-s`, role: 'admin', tenantId: T, type: 'staff' }, '1h');
    const find = async (text: string) => {
      const { json } = await call(GET, `/x?search=${encodeURIComponent(text)}`, { token });
      return (json.customers ?? json).map((r: { id: string; customerId?: string }) => (r.customerId ?? r.id).slice(-1)).sort();
    };
    for (const text of ['081234567001', '+62 812-3456-7001', '6281234567001']) expect(await find(text)).toEqual(['a']);
    expect(await find('0812 3456 7002')).toEqual(['b']);
    expect(await find('08123456700')).toEqual(['a', 'b']);
    expect(await find('089999999999')).toEqual([]);
  });

  it('also when the stored number has dashes', () => {
    expect(phoneIncludes('0812-3456-7001', '+62 812 3456 7001', 'ID')).toBe(true);
    expect(phoneIncludes('081234567001', 'budi', 'ID')).toBe(false);
    expect(phoneIncludes(null, '0812', 'ID')).toBe(false);
  });
});
