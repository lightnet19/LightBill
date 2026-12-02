/**
 * Expenses, ODCs and ODPs can only be changed or deleted by staff of the ISP
 * they belong to; an ODP can only hang off the ISP's own ODC.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';
import { staffToken } from './helpers/auth';
import * as expensesApi from '@/app/api/expenses/route';
import * as odcApi from '@/app/api/network/odc/route';
import * as odpApi from '@/app/api/network/odp/route';
import * as jobsApi from '@/app/api/jobs/route';
import * as fieldRegApi from '@/app/api/field-registration/route';
import * as ontApi from '@/app/api/olt/[oltId]/ont/route';

const O = 'tenant-records-other';
const otherOwner = () => signToken({ id: `${O}-owner`, username: 'o', role: 'owner', tenantId: O, type: 'staff' }, '1h');

async function reset() {
  await prisma.technicianJob.deleteMany({ where: { tenantId: FX.tenantId, title: 'REC job' } });
  await prisma.customerRegistration.deleteMany({ where: { tenantId: FX.tenantId, nickname: 'recodp' } });
  await prisma.oltDevice.deleteMany({ where: { tenantId: FX.tenantId, name: 'REC OLT' } });
  await prisma.customer.deleteMany({ where: { tenantId: O } });
  await prisma.package.deleteMany({ where: { tenantId: O } });
  await prisma.router.deleteMany({ where: { tenantId: O } });
  await prisma.odp.deleteMany({ where: { tenantId: { in: [O, FX.tenantId] }, name: { startsWith: 'REC ' } } });
  await prisma.odc.deleteMany({ where: { tenantId: { in: [O, FX.tenantId] }, name: { startsWith: 'REC ' } } });
  await prisma.expense.deleteMany({ where: { tenantId: { in: [O, FX.tenantId] }, category: 'REC' } });
  await prisma.activityLog.deleteMany({ where: { tenantId: O } });
  await prisma.staff.deleteMany({ where: { tenantId: O } });
}
beforeEach(async () => {
  await reset();
  await prisma.tenant.upsert({ where: { id: O }, update: {}, create: { id: O, name: 'ISP Lain', slug: O } });
  await prisma.staff.create({ data: { id: `${O}-owner`, tenantId: O, name: 'Owner', username: `${O}-owner`, passwordHash: 'x', role: 'owner' } });
});
afterAll(reset);

describe('expenses', () => {
  it('another ISP cannot change or delete them', async () => {
    const e = await prisma.expense.create({ data: { tenantId: FX.tenantId, category: 'REC', amount: 500000 } });
    const tok = await otherOwner();
    expect((await call(expensesApi.POST, '/api/expenses', { token: tok, body: { action: 'update', id: e.id, category: 'REC', amount: 1 } })).status).toBe(404);
    expect((await call(expensesApi.POST, '/api/expenses', { token: tok, body: { action: 'delete', id: e.id } })).status).toBe(404);
    expect((await prisma.expense.findUnique({ where: { id: e.id } }))!.amount).toBe(500000);
  });

  it('own staff can', async () => {
    const e = await prisma.expense.create({ data: { tenantId: FX.tenantId, category: 'REC', amount: 500000 } });
    const tok = await staffToken('owner');
    expect((await call(expensesApi.POST, '/api/expenses', { token: tok, body: { action: 'update', id: e.id, category: 'REC', amount: 600000 } })).status).toBe(200);
    expect((await call(expensesApi.POST, '/api/expenses', { token: tok, body: { action: 'delete', id: e.id } })).status).toBe(200);
  });
});

describe('ODC and ODP', () => {
  it('another ISP cannot change or delete them', async () => {
    const odc = await prisma.odc.create({ data: { tenantId: FX.tenantId, name: 'REC ODC' } });
    const odp = await prisma.odp.create({ data: { tenantId: FX.tenantId, name: 'REC ODP', odcId: odc.id } });
    const tok = await otherOwner();
    expect((await call(odcApi.POST, '/api/network/odc', { token: tok, body: { action: 'update', id: odc.id, name: 'REC diubah' } })).status).toBe(404);
    expect((await call(odcApi.POST, '/api/network/odc', { token: tok, body: { action: 'delete', id: odc.id } })).status).toBe(404);
    expect((await call(odpApi.POST, '/api/network/odp', { token: tok, body: { action: 'update', id: odp.id, name: 'REC diubah' } })).status).toBe(404);
    expect((await call(odpApi.POST, '/api/network/odp', { token: tok, body: { action: 'delete', id: odp.id } })).status).toBe(404);
    expect(await prisma.odc.findUnique({ where: { id: odc.id } })).toMatchObject({ name: 'REC ODC' });
    expect(await prisma.odp.findUnique({ where: { id: odp.id } })).toMatchObject({ name: 'REC ODP' });
  });

  it('an ODP cannot be attached to another ISP\'s ODC', async () => {
    const odc = await prisma.odc.create({ data: { tenantId: FX.tenantId, name: 'REC ODC' } });
    const res = await call(odpApi.POST, '/api/network/odp', { token: await otherOwner(), body: { action: 'create', name: 'REC ODP Lain', odcId: odc.id } });
    expect(res.status).toBe(400);
    expect(await prisma.odp.count({ where: { tenantId: O } })).toBe(0);
  });
});

describe('references to another ISP\'s records', () => {
  it('a job cannot be assigned to another ISP\'s technician', async () => {
    const res = await call(jobsApi.POST, '/api/jobs', { token: await staffToken('admin'), body: { action: 'create', staffId: `${O}-owner`, title: 'REC job', type: 'install' } });
    expect(res.status).toBe(404);
    expect(await prisma.technicianJob.count({ where: { title: 'REC job' } })).toBe(0);
  });

  it('a job only takes known statuses and types', async () => {
    const tok = await staffToken('admin');
    expect((await call(jobsApi.POST, '/api/jobs', { token: tok, body: { action: 'create', staffId: FX.staffId('teknisi'), title: 'REC job', type: 'bogus' } })).status).toBe(400);
    const job = await prisma.technicianJob.create({ data: { tenantId: FX.tenantId, staffId: FX.staffId('teknisi'), title: 'REC job', type: 'install' } });
    expect((await call(jobsApi.POST, '/api/jobs', { token: tok, body: { action: 'update_status', id: job.id, status: 'paid' } })).status).toBe(400);
    expect((await call(jobsApi.POST, '/api/jobs', { token: tok, body: { action: 'update_status', id: job.id, status: 'completed' } })).status).toBe(200);
  });

  it('a field registration cannot point at another ISP\'s ODP', async () => {
    const odp = await prisma.odp.create({ data: { tenantId: O, name: 'REC ODP Lain' } });
    const res = await call(fieldRegApi.POST, '/api/field-registration', {
      token: await staffToken('admin'),
      body: { nameKtp: 'Rec Odp', nickname: 'recodp', phone: '081233334444', address: 'Jl. Rec', idNumber: '3509011234569999', packageId: FX.packageId, routerId: FX.routerId, odpId: odp.id },
    });
    expect(res.status).toBe(404);
    expect(await prisma.customerRegistration.count({ where: { nickname: 'recodp' } })).toBe(0);
  });

  it('an ONT cannot be linked to another ISP\'s customer', async () => {
    await prisma.router.create({ data: { id: `${O}-r`, tenantId: O, name: 'R', host: '192.0.2.90', username: 'a', password: 'b' } });
    await prisma.package.create({ data: { id: `${O}-p`, tenantId: O, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
    const cust = await prisma.customer.create({ data: { tenantId: O, routerId: `${O}-r`, packageId: `${O}-p`, name: 'Lain', status: 'active' } });
    const olt = await prisma.oltDevice.create({ data: { tenantId: FX.tenantId, name: 'REC OLT', vendor: 'simulation', host: '192.0.2.91', username: 'u', password: 'p' } });
    const res = await call(ontApi.POST, `/api/olt/${olt.id}/ont`, {
      params: { oltId: olt.id }, token: await staffToken('admin'),
      body: { sn: 'ZTEGREC00001', ponPort: '1/1/1', onuId: 1, onuType: 'F609', vlan: 100, customerId: cust.id },
    });
    expect(res.status).toBe(404);
    expect(await prisma.ontDevice.count({ where: { oltId: olt.id } })).toBe(0);
  });
});
