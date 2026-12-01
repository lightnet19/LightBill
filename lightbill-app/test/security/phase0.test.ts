import { describe, it, expect, beforeAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken, clientToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as clientAuth from '@/app/api/client/auth/route';
import * as clientDashboard from '@/app/api/client/dashboard/route';
import * as customers from '@/app/api/customers/route';
import * as refresh from '@/app/api/auth/refresh/route';
import * as restore from '@/app/api/backup/restore/route';
import * as simulator from '@/app/api/payment/simulator/webhook/route';
import * as mitra from '@/app/api/mitra/route';
import * as hotspot from '@/app/api/hotspot/route';
import * as hotspotBatch from '@/app/api/hotspot/[batchId]/route';
import * as pingStats from '@/app/api/routers/[id]/ping-stats/route';
import * as publicInvoices from '@/app/api/public/[tenantSlug]/invoices/route';
import * as publicInvoice from '@/app/api/public/invoice/[id]/route';
import * as isolirLookup from '@/app/api/isolir/lookup/route';

let admin: string, teknisi: string;
beforeAll(async () => {
  admin = await staffToken('admin');
  teknisi = await staffToken('teknisi');
});

describe('SEC-C01 customer portal token', () => {
  it('rejects legacy unsigned base64 tokens', async () => {
    const forged = Buffer.from(`client_${FX.customerActive}:${FX.tenantId}`).toString('base64');
    const r = await call(clientDashboard.GET, '/api/client/dashboard', { token: forged });
    expect(r.status).toBe(401);
  });
  it('accepts a signed client token', async () => {
    const r = await call(clientDashboard.GET, '/api/client/dashboard', { token: await clientToken() });
    expect(r.status).toBe(200);
  });
  it('does not accept a client token on staff APIs or refresh', async () => {
    const t = await clientToken();
    expect((await call(customers.GET, '/api/customers', { token: t })).status).toBe(401);
    expect((await call(refresh.POST, '/api/auth/refresh', { token: t, method: 'POST' })).status).toBe(401);
  });
  it('does not accept a staff token on client APIs', async () => {
    expect((await call(clientDashboard.GET, '/api/client/dashboard', { token: admin })).status).toBe(401);
  });
});

describe('SEC-C02 customer portal login', () => {
  const login = (identifier: string, phone: string, ip = '198.51.100.1') =>
    call(clientAuth.POST, '/api/client/auth', { body: { identifier, phone }, headers: { 'x-forwarded-for': ip } });

  it.each(['x', '1', '01', '00000000'])('rejects phone %j', async (phone) => {
    expect((await login(FX.customerPppoe, phone, `198.51.100.${phone.length + 10}`)).status).toBe(401);
  });
  it('returns the same status for unknown customers', async () => {
    expect((await login('nobody', FX.customerPhone, '198.51.100.30')).status).toBe(401);
  });
  it.each(['081234500001', '+62 812-3450-0001', '6281234500001'])('accepts equivalent phone format %j', async (phone) => {
    const r = await login(FX.customerPppoe, phone, `198.51.100.${40 + phone.length}`);
    expect(r.status).toBe(200);
    expect(typeof r.json.token).toBe('string');
  });
  it('rate limits repeated attempts per identifier', async () => {
    for (let i = 0; i < 5; i++) await login('pppoe-isolir', '081200000000', `203.0.113.${i}`);
    expect((await login('pppoe-isolir', '081200000000', '203.0.113.99')).status).toBe(429);
  });
});

describe('SEC-C03 backup restore', () => {
  const staffCsv = () => {
    const form = new FormData();
    form.set('mode', 'add');
    form.set('file', new File(['id,name,username,passwordHash,role,isActive\nevil,Evil,evil,x,admin,true\n'], 'staff.csv'));
    return form;
  };
  it('forbids teknisi', async () => {
    expect((await call(restore.POST, '/api/backup/restore', { method: 'POST', token: teknisi, form: staffCsv() })).status).toBe(403);
  });
  it('forbids admin when an owner account exists', async () => {
    expect((await call(restore.POST, '/api/backup/restore', { method: 'POST', token: admin, form: staffCsv() })).status).toBe(403);
  });
});

describe('SEC-C04 payment simulator webhook', () => {
  it('is disabled outside development unless enabled explicitly', async () => {
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      const r = await call(simulator.POST, '/api/payment/simulator/webhook', { body: { externalRef: 'x', status: 'paid' } });
      expect(r.status).toBe(404);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prev;
    }
  });
  it('never settles non-simulator transactions', async () => {
    await prisma.invoice.update({ where: { id: FX.invoiceUnpaid }, data: { externalId: 'TRIPAY-1' } });
    await prisma.paymentTransaction.create({
      data: { tenantId: FX.tenantId, invoiceId: FX.invoiceUnpaid, gateway: 'tripay', externalRef: 'TRIPAY-1', amount: 100000, fee: 0, totalPaid: 100000, status: 'pending' },
    });
    const r = await call(simulator.POST, '/api/payment/simulator/webhook', { body: { externalRef: 'TRIPAY-1', status: 'paid' } });
    expect(r.status).toBe(404);
    const inv = await prisma.invoice.findUnique({ where: { id: FX.invoiceUnpaid } });
    expect(inv?.status).toBe('terbit');
  });
});

describe('SEC-C08 mitra endpoint', () => {
  it('requires authentication', async () => {
    expect((await call(mitra.GET, '/api/mitra')).status).toBe(401);
    const r = await call(mitra.POST, '/api/mitra', { body: { action: 'deposit', id: FX.mitraId, amount: 1000000 } });
    expect(r.status).toBe(401);
  });
  it('forbids teknisi from depositing', async () => {
    const r = await call(mitra.POST, '/api/mitra', { token: teknisi, body: { action: 'deposit', id: FX.mitraId, amount: 1000 } });
    expect(r.status).toBe(403);
  });
  it('rejects non-integer deposits', async () => {
    const r = await call(mitra.POST, '/api/mitra', { token: admin, body: { action: 'deposit', id: FX.mitraId, amount: 1.5 } });
    expect(r.status).toBe(400);
  });
});

describe('SEC-C09 hotspot endpoints', () => {
  it('require authentication', async () => {
    expect((await call(hotspot.GET, '/api/hotspot')).status).toBe(401);
    expect((await call(hotspot.POST, '/api/hotspot', { body: {} })).status).toBe(401);
    expect((await call(hotspotBatch.GET, '/api/hotspot/x', { params: { batchId: 'x' } })).status).toBe(401);
  });
  it('do not expose router credentials', async () => {
    const r = await call(hotspot.GET, '/api/hotspot', { token: admin });
    expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/"password"|"host"/);
  });
});

describe('SEC-H04 data-leaking endpoints', () => {
  it('ping-stats requires authentication', async () => {
    const r = await call(pingStats.GET, `/api/routers/${FX.routerId}/ping-stats`, { params: { id: FX.routerId } });
    expect(r.status).toBe(401);
  });
  it('public invoices expose no internal references', async () => {
    const r = await call(publicInvoices.GET, `/api/public/test-isp/invoices?customerId=${FX.customerPppoe}&phone4=0001`, {
      params: { tenantSlug: 'test-isp' }, headers: { 'x-forwarded-for': '192.0.2.50' },
    });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.json.invoices)).not.toMatch(/tenantId|externalId|paymentToken|notes/);
  });
  it('public invoice page omits customer contact details', async () => {
    const r = await call(publicInvoice.GET, `/api/public/invoice/${FX.invoiceUnpaid}`, { params: { id: FX.invoiceUnpaid } });
    expect(r.status).toBe(200);
    expect(Object.keys(r.json.customer)).not.toEqual(expect.arrayContaining(['phone']));
    expect(r.json.customer.address).toBeUndefined();
  });
  it('isolir lookup omits phone and address', async () => {
    const r = await call(isolirLookup.GET, '/api/isolir/lookup?query=pppoe-isolir&phone4=0002', { headers: { 'x-forwarded-for': '192.0.2.60' } });
    expect(r.json.found).toBe(true);
    expect(r.json.customer.phone).toBeUndefined();
    expect(r.json.customer.address).toBeUndefined();
  });
});
