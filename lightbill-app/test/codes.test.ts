/** The number of a bill or a ticket is the same wherever it is shown, and leads staff to that one record. */
import fs from 'fs';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { codeInSearch, invoiceCode, ticketCode } from '@/lib/codes';
import { outageReply, reportOutage } from '@/lib/outage-ticket';
import * as invoices from '@/app/api/invoices/route';

const T = 'tenant-codes';
const C = `${T}-c`;
const clean = () => prisma.tenant.deleteMany({ where: { id: T } });

beforeAll(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: 'ISP Nomor', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 'k', username: `${T}-s`, passwordHash: 'x', role: 'kasir' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '1M/1M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Budi', phone: '0812', address: 'x' } });
});
afterAll(clean);

describe('bill numbers', () => {
  it('differ between bills made in one run, and find their bill in Billing', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) {
      ids.push((await prisma.invoice.create({ data: { tenantId: T, customerId: C, period: `${2100 + i}-01`, amount: 1, dueDate: new Date(), status: 'terbit' } })).id);
    }
    expect(new Set(ids.map(invoiceCode)).size).toBe(30);
    const token = await signToken({ id: `${T}-s`, username: `${T}-s`, role: 'kasir', tenantId: T, type: 'staff' }, '1h');
    const find = async (text: string) => ((await call(invoices.GET, `/x?search=${encodeURIComponent(text)}`, { token })).json as { id: string }[]).map((i) => i.id);
    expect(await find(invoiceCode(ids[7]))).toEqual([ids[7]]);
    expect(await find(` ${invoiceCode(ids[8]).toLowerCase()} `)).toEqual([ids[8]]);
    expect(await find('budi')).toHaveLength(30);
    expect(await find('INV-ZZZZZZZZ')).toEqual([]);
  });

  it('are recognised with or without their prefix', () => {
    expect(['INV-1A2B3C4D', '#1a2b3c', 'LNB-1A2B3C', '1a2b3c4d'].map(codeInSearch)).toEqual(['1a2b3c4d', '1a2b3c', '1a2b3c', '1a2b3c4d']);
    expect(['budi', 'budi santoso', '', 'INV-'].map(codeInSearch)).toEqual([null, null, null, null]);
  });

  it('are made in one place only', () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.tsx$/.test(f.name) && /(INV|LNB|RECEIPT)-\$?\{|(TIKET |>)#\{[^}]*\bid\b/.test(fs.readFileSync(p, 'utf8'))) found.push(p);
      }
    };
    walk(path.join(process.cwd(), 'src'));
    expect(found).toEqual([]);
  });
});

it('a customer who writes again while the ticket is on hold stays in that ticket, under the same number', async () => {
  const customer = { id: C, tenantId: T };
  const first = await reportOutage(customer, 'internet mati', 'WA Bot');
  await prisma.ticket.update({ where: { id: first.id }, data: { status: 'PENDING' } });
  const again = await reportOutage(customer, 'saya sudah di rumah', 'WA Bot');
  expect(again).toEqual({ id: first.id, isNew: false });
  for (const t of [first, again]) expect(outageReply('Budi', t, 'id')).toContain(`*Nomor Tiket:* ${ticketCode(first.id)}\n`);
});
