/** An ISP in any country: its phone numbers, its currency, and Indonesia as before. */
import fs from 'fs';
import path from 'path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { COUNTRIES } from '@/lib/countries';
import { currencyDigits, formatMoney, fromUnits, isCurrency, parseMoney, toUnits } from '@/lib/money';
import { buyerPhone, normalizePhone, waNumber } from '@/lib/phone-format';
import { phoneIncludes } from '@/lib/phone-search';
import { phonesMatch } from '@/lib/phone';
import { findCustomerByPhone } from '@/lib/customer-by-phone';
import { requestedAmount } from '@/lib/partner-deposits';
import { extractForeignAmount } from '@/lib/ocr';
import { isTimezone } from '@/lib/time';
import { call } from './helpers/request';
import * as tenantRoute from '@/app/api/tenant/route';
import * as invoices from '@/app/api/invoices/route';
import * as customers from '@/app/api/customers/route';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';
import * as clientAuth from '@/app/api/client/auth/route';
import * as deposit from '@/app/api/reseller/deposit/route';
import * as mitra from '@/app/api/mitra/route';

const T = 'wm-us';
const clean = () => prisma.tenant.deleteMany({ where: { id: T } });
const token = (id = `${T}-s`, role = 'owner') => signToken({ id, username: id, role, tenantId: T, type: 'staff' }, '1h');
const settings = async (body: Record<string, unknown>) => call(tenantRoute.PUT, '/api/tenant', { method: 'PUT', token: await token(), body });
const pkg = () => prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 2999, speed: '1M/1M', profileName: 'p' } });
const customer = (phone: string) => prisma.customer.create({ data: { id: `${T}-c`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Cust', status: 'active', phone } });

beforeEach(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T, country: 'US', currency: 'USD', timezone: 'America/New_York' } });
  await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 's', username: `${T}-s`, passwordHash: 'x', role: 'owner' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
});
afterAll(clean);

describe('phone numbers', () => {
  it.each([
    ['0812-3456-7890', 'ID', '6281234567890'], ['+62 812 3456 7890', 'ID', '6281234567890'], ['81234567890', 'ID', '6281234567890'],
    ['+60 12-345 6789', 'ID', '60123456789'], ['60123456789', 'ID', '60123456789'], ['0060123456789', 'ID', '60123456789'],
    ['012-345 6789', 'MY', '60123456789'], ['60123456789', 'MY', '60123456789'], ['9123 4567', 'SG', '6591234567'],
    ['(202) 555-0123', 'US', '12025550123'], ['0501234567', 'SA', '966501234567'], ['8 912 345-67-89', 'RU', '79123456789'],
    ['312 345 6789', 'IT', '393123456789'], ['07911 123456', 'GB', '447911123456'], ['+6281234567890', 'US', '6281234567890'],
  ])('%s in %s', (typed, country, expected) => expect(normalizePhone(typed, country)).toBe(expected));

  it('refuses what cannot be one', () => {
    for (const [n, c] of [['12', 'ID'], ['abc', 'US'], ['+1', 'US'], ['123', 'SG']]) expect(normalizePhone(n, c)).toBeNull();
  });

  it('keeps a stored international number the same when it is read again', () => {
    for (const c of COUNTRIES.keys()) expect(waNumber('+393931234567', c)).toBe('393931234567');
    expect(waNumber(buyerPhone('393931234567', 'IT'), 'IT')).toBe('393931234567');
  });

  it('match and are found however they are written', () => {
    expect(phonesMatch('+1 202 555 0123', '(202) 555-0123', 'US')).toBe(true);
    expect(phonesMatch('+62 202 555 0123', '(202) 555-0123', 'US')).toBe(false);
    expect(phoneIncludes('(202) 555-0123', '+1 202-555-0123', 'US')).toBe(true);
    expect(phoneIncludes('012-3456789', '+60 12 345 6789', 'MY')).toBe(true);
  });

  it('identify the customer who writes on WhatsApp or signs in', async () => {
    await pkg(); await customer('(202) 555-0123');
    expect((await findCustomerByPhone('12025550123', T))?.id).toBe(`${T}-c`);
    expect(await findCustomerByPhone('6202555 0123'.replace(' ', ''), T)).toBeNull();
    const res = await call(clientAuth.POST, '/api/client/auth', { method: 'POST', body: { identifier: `${T}-c`, phone: '2025550123' }, headers: { 'x-forwarded-for': '203.0.113.77' } });
    expect(res.status).toBe(200);
  });

  it('are checked by the rules of the ISP\'s country', async () => {
    await pkg();
    const add = async (phone: string) => call(customers.POST, '/api/customers', { method: 'POST', token: await token(), body: { name: 'Jane Doe', phone, idNumber: 'D123-4567', routerId: `${T}-r`, packageId: `${T}-p`, pppoeUser: `jane${phone.length}` } });
    expect((await add('0812')).status).toBe(400);
    expect((await add('0812')).json.error).toContain('+1');
    expect((await add('202-555-0123')).status).toBeLessThan(300);
  });
});

describe('money', () => {
  it('Rupiah is written as before', () => {
    expect(formatMoney(150000, 'IDR')).toBe('Rp 150.000');
    expect(formatMoney(-5000, 'IDR')).toBe('-Rp 5.000');
    expect(currencyDigits('IDR')).toBe(0);
  });
  it('other currencies have their own decimals', () => {
    expect(formatMoney(2999, 'USD')).toBe('US$29,99');
    expect(formatMoney(3000, 'USD')).not.toContain(',');
    expect(formatMoney(1500, 'KWD')).toContain('1,5');
    expect(formatMoney(1500, 'JPY')).toContain('1.500');
  });
  it('survives typing and reading back in every currency', () => {
    for (const c of Intl.supportedValuesOf('currency')) for (const amount of [1, 999, 2999, 123456789]) {
      expect(fromUnits(toUnits(amount, c), c), c).toBe(amount);
      expect(parseMoney(formatMoney(amount, c), c), c).toBe(amount);
    }
  });
  it('every country suggests a real currency and timezone', () => {
    expect(COUNTRIES.size).toBeGreaterThan(240);
    for (const [code, c] of COUNTRIES) expect(isCurrency(c.currency) && isTimezone(c.timezone), code).toBe(true);
    expect(COUNTRIES.get('ID')).toEqual({ currency: 'IDR', timezone: 'Asia/Jakarta' });
  });
  it('is read from receipts', () => {
    expect(extractForeignAmount('Ref 99887766\nTotal: $1,234.50', 'USD')).toBe(123450);
    expect(extractForeignAmount('Total 29,99 EUR', 'EUR')).toBe(2999);
    expect(extractForeignAmount('MYR 1.250', 'MYR')).toBe(125000);
    expect(extractForeignAmount('Ref 99887766', 'USD')).toBeNull();
  });

  it('a bill with tax and fee is exact to the cent, and its page knows the currency', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { enablePPN: true, ppnRate: 8.25, ppnType: 'exclusive', enableAdminFee: true, adminFeeType: 'flat', adminFeeValue: 150 } });
    await pkg(); await customer('2025550123');
    const res = await call(invoices.POST, '/api/invoices', { method: 'POST', token: await token(), body: { customerId: `${T}-c`, period: '2030-05', amount: 2999, dueDate: '2030-05-20', enableTax: true } });
    expect(res.status).toBeLessThan(300);
    const inv = await prisma.invoice.findFirstOrThrow({ where: { customerId: `${T}-c` } });
    expect([inv.taxAmount, inv.adminFee, inv.totalAmount]).toEqual([247, 150, 3396]);
    const page = await call(publicInvoice.GET, `/api/public/invoice/${inv.id}`, { params: { id: inv.id } });
    expect(page.json.tenant).toMatchObject({ currency: 'USD', country: 'US', timezone: 'America/New_York' });
  });

  it('a partner\'s reported transfer keeps its cents until staff approve it', async () => {
    await prisma.staff.create({ data: { id: `${T}-m`, tenantId: T, name: 'm', username: `${T}-m`, passwordHash: 'x', role: 'reseller' } });
    await prisma.mitra.create({ data: { id: `${T}-mm`, tenantId: T, name: 'M', slug: `${T}-m`, staffId: `${T}-m`, balance: 0 } });
    const res = await call(deposit.POST, '/api/reseller/deposit', { method: 'POST', token: await token(`${T}-m`, 'reseller'), body: { amount: 10050, senderBank: 'Chase via app', senderName: 'M', notes: '' } });
    expect(res.status).toBe(200);
    expect((await call(mitra.GET, '/api/mitra', { token: await token() })).json.depositRequests[0].amount).toBe(10050);
    expect(requestedAmount('[PENDING] Konfirmasi Rp 100.000 via BCA a/n X', 'IDR')).toBe(100000);
  });
});

describe('settings', () => {
  it('change country and currency while there are no amounts, and clear old fixed amounts', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { country: 'ID', currency: 'IDR', adminFeeValue: 2500 } });
    expect((await settings({ country: 'MY', currency: 'MYR', timezone: 'Asia/Kuala_Lumpur' })).status).toBe(200);
    expect(await prisma.tenant.findUnique({ where: { id: T } })).toMatchObject({ country: 'MY', currency: 'MYR', timezone: 'Asia/Kuala_Lumpur', adminFeeValue: 0 });
  });
  it('refuse another currency once a price exists', async () => {
    await pkg();
    expect((await settings({ currency: 'EUR' })).status).toBe(409);
    expect((await settings({ currency: 'USD', country: 'CA' })).status).toBe(200);
    expect((await call(tenantRoute.GET, '/api/tenant', { token: await token() })).json.currencyLocked).toBe(true);
  });
  it('refuse gateways that only take Rupiah', async () => {
    expect((await settings({ paymentGateway: 'midtrans' })).status).toBe(400);
    expect((await settings({ paymentGateway: 'midtrans', currency: 'IDR' })).status).toBe(200);
    expect((await settings({ currency: 'USD' })).status).toBe(400);
    expect((await settings({ currency: 'USD', paymentGateway: 'none' })).status).toBe(200);
  });
  it.each([{ country: 'XX' }, { currency: 'ABC' }, { currency: 5 }])('refuse %o', async (body) => expect((await settings(body)).status).toBe(400));
});

it('no page or message writes a currency of its own', () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(e.name)) fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/\bRp\.? ?[$\d{]|\(Rp\)|\(IDR\)|currency: 'IDR',? *(style|minimum)|style: 'currency'/.test(line) && !/^\s*(\*|\/\/|\/\*)/.test(line)) found.push(`${file}:${i + 1} ${line.trim().slice(0, 80)}`);
      });
    }
  };
  walk('src');
  // The formatter itself, the sample of a template, the reader of Indonesian receipts, and a Rupiah gateway's fee.
  expect(found.filter((f) => !/lib\/(money|template-variables|ocr)\.ts|biaya QRIS/.test(f))).toEqual([]);
});
