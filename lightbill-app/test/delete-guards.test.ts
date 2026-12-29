/** Deleting a record must not silently take money or staff history with it. */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import * as invoices from '@/app/api/invoices/route';
import * as staffApi from '@/app/api/staff/route';
import * as customersApi from '@/app/api/customers/route';
import * as odpApi from '@/app/api/network/odp/route';
import { approveRegistration } from '@/lib/field-registration-service';
import { call } from './helpers/request';
import { signToken } from '@/lib/jwt';

const T = 'tenant-delete';
let token: string;

async function wipe() {
  await prisma.customerRegistration.deleteMany({ where: { tenantId: T } });
  await prisma.deviceAsset.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T } });
  await prisma.router.create({ data: { id: 'router-delete', tenantId: T, name: 'R', host: '192.0.2.8', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: 'pkg-delete', tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  await prisma.customer.create({ data: { id: 'cust-delete', tenantId: T, routerId: 'router-delete', packageId: 'pkg-delete', name: 'Sari' } });
  await prisma.staff.create({ data: { id: 'del-owner', tenantId: T, name: 'o', username: 'del-owner', passwordHash: 'x', role: 'owner' } });
  await prisma.staff.create({ data: { id: 'del-tech', tenantId: T, name: 'Budi', username: 'del-tech', passwordHash: 'x', role: 'teknisi' } });
  token = await signToken({ id: 'del-owner', username: 'del-owner', role: 'owner', tenantId: T, type: 'staff' }, '1h');
});
afterAll(wipe);

const bill = (status: string) =>
  prisma.invoice.create({ data: { id: 'inv-delete', tenantId: T, customerId: 'cust-delete', period: '2030-01', amount: 100000, status, dueDate: new Date('2030-01-20') } });
const removeBill = () => call(invoices.DELETE, '/x', { method: 'DELETE', token, body: { id: 'inv-delete' } });
const removeStaff = () => call(staffApi.POST, '/x', { token, body: { action: 'delete', id: 'del-tech' } });
const logs = () => prisma.activityLog.findMany({ where: { tenantId: T } });

describe('deleting a bill', () => {
  it('keeps a paid bill: it is the record of money received', async () => {
    await bill('lunas');
    expect((await removeBill()).status).toBe(409);
    expect(await prisma.invoice.count({ where: { tenantId: T } })).toBe(1);
  });

  it('records who deleted an unpaid one', async () => {
    await bill('terbit');
    expect((await removeBill()).status).toBe(200);
    expect((await logs())[0]).toMatchObject({ action: 'invoice_delete', staffId: 'del-owner', detail: expect.stringContaining('2030-01') });
  });

  it('answers 404 for one that is not there', async () => {
    expect((await removeBill()).status).toBe(404);
  });
});

describe('deleting a staff account', () => {
  it.each([
    ['payroll', () => prisma.payroll.create({ data: { tenantId: T, staffId: 'del-tech', period: '2030-01', baseSalary: 1, totalAllowance: 0, totalIncentive: 0, totalDeduction: 0, netSalary: 1, status: 'PAID' } })],
    ['attendance', () => prisma.attendance.create({ data: { tenantId: T, staffId: 'del-tech', type: 'in' } })],
    ['incentive', () => prisma.incentiveLog.create({ data: { tenantId: T, staffId: 'del-tech', type: 'TICKET_RESOLVED', amount: 1, referenceId: 'x' } })],
    ['inventory history', () => prisma.inventoryLog.create({ data: { tenantId: T, assetType: 'DEVICE', action: 'BORROWED', actorId: 'del-tech', description: 'x' } })],
  ])('is refused when it would erase %s', async (_name, record) => {
    await record();
    const res = await removeStaff();
    expect(res.status).toBe(409);
    expect(res.json.error).toContain('Nonaktifkan');
    expect(await prisma.staff.count({ where: { id: 'del-tech' } })).toBe(1);
  });

  it('works for an account with no history', async () => {
    expect((await removeStaff()).status).toBe(200);
  });
});

describe('company devices', () => {
  const device = (over: object) => prisma.deviceAsset.create({ data: { id: 'dev-delete', tenantId: T, category: 'ONT', brand: 'B', model: 'M', sn: 'SN-DEL', ...over } });
  const removeCustomer = () => call(customersApi.DELETE, '/x', { method: 'DELETE', token, body: { id: 'cust-delete' } });

  it('are not lost with the customer who has one installed', async () => {
    await device({ status: 'INSTALLED', customerId: 'cust-delete' });
    expect((await removeCustomer()).status).toBe(409);
    await prisma.deviceAsset.update({ where: { id: 'dev-delete' }, data: { status: 'AVAILABLE', customerId: null } });
    expect((await removeCustomer()).status).toBe(200);
  });

  it('are not lost with the technician who borrowed one', async () => {
    await device({ status: 'BORROWED', staffId: 'del-tech' });
    expect((await removeStaff()).status).toBe(409);
  });
});

describe('deleting an ODP', () => {
  const registration = () => prisma.customerRegistration.create({ data: { id: 'reg-delete', tenantId: T, status: 'pending', nameKtp: 'Ani', nickname: 'ani', phone: '0812', address: 'x', idNumber: '3509000000000009', packageId: 'pkg-delete', routerId: 'router-delete', pppoeUser: 'ani-del', pppoePass: 'x', odpId: 'odp-delete', odpPort: 2 } });
  beforeEach(() => prisma.odp.create({ data: { id: 'odp-delete', tenantId: T, name: 'ODP', capacity: 8 } }));

  it('frees its ports, and waiting registrations can still be approved', async () => {
    await prisma.customer.update({ where: { id: 'cust-delete' }, data: { odpId: 'odp-delete', odpPort: 3 } });
    await registration();
    expect((await call(odpApi.POST, '/x', { token, body: { action: 'delete', id: 'odp-delete' } })).status).toBe(200);
    expect(await prisma.customer.findUnique({ where: { id: 'cust-delete' } })).toMatchObject({ odpId: null, odpPort: null });
    expect((await approveRegistration('reg-delete', 'del-owner', T)).customer).toMatchObject({ odpId: null, odpPort: null });
  });

  it('also when the ODP was deleted before this was handled', async () => {
    await registration();
    await prisma.odp.delete({ where: { id: 'odp-delete' } });
    expect((await approveRegistration('reg-delete', 'del-owner', T)).customer.odpId).toBeNull();
  });
});
