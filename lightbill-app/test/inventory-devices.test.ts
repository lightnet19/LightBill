/**
 * Device inventory: only known statuses, valid dates and sane batch sizes
 * are accepted, so bad input gets a clear 400 instead of a crash or a
 * device stuck in a status the rest of the app does not know.
 */
import { describe, it, expect, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as devicesApi from '@/app/api/inventory/devices/route';
import * as deviceApi from '@/app/api/inventory/devices/[id]/route';

afterAll(async () => {
  await prisma.inventoryLog.deleteMany({ where: { tenantId: FX.tenantId, deviceAsset: { sn: { startsWith: 'INVT-' } } } });
  await prisma.deviceAsset.deleteMany({ where: { tenantId: FX.tenantId, sn: { startsWith: 'INVT-' } } });
});

const add = async (body: Record<string, unknown>) =>
  call(devicesApi.POST, '/api/inventory/devices', { token: await staffToken('admin'), body: { category: 'ONT', brand: 'ZTE', model: 'F609', ...body } });

describe('device inventory', () => {
  it('adds devices and refuses broken input with 400', async () => {
    expect((await add({ items: [{ sn: 'INVT-1' }] })).status).toBe(200);
    expect((await add({ items: [{ sn: 42 }] })).status).toBe(200); // reported per item, not a crash
    expect((await add({ items: [{ sn: 'INVT-2' }], purchaseDate: 'kemarin' })).status).toBe(400);
    expect((await add({ items: Array.from({ length: 501 }, (_, i) => ({ sn: `INVT-X${i}` })) })).status).toBe(400);
    expect(await prisma.deviceAsset.count({ where: { sn: { startsWith: 'INVT-X' } } })).toBe(0);
  });

  it('accepts only known statuses on update', async () => {
    // Its own device, so the test does not depend on running after the one above.
    const d = await prisma.deviceAsset.create({ data: { tenantId: FX.tenantId, category: 'ONT', brand: 'ZTE', model: 'F609', sn: `INVT-S${Date.now()}` } });
    const put = async (body: Record<string, unknown>) =>
      call(deviceApi.PUT, `/api/inventory/devices/${d!.id}`, { method: 'PUT', params: { id: d!.id }, token: await staffToken('admin'), body });
    expect((await put({ status: 'HILANG' })).status).toBe(400);
    expect((await put({ status: 'DAMAGED' })).status).toBe(200);
    expect((await prisma.deviceAsset.findUnique({ where: { id: d!.id } }))!.status).toBe('DAMAGED');
  });

  it('clears a purchase date that was entered by mistake', async () => {
    const d = await prisma.deviceAsset.create({ data: { tenantId: FX.tenantId, category: 'ONT', brand: 'ZTE', model: 'F609', sn: `INVT-P${Date.now()}`, purchaseDate: new Date('2030-01-01'), warrantyExpiry: new Date('2031-01-01') } });
    const put = async (body: Record<string, unknown>) =>
      call(deviceApi.PUT, `/api/inventory/devices/${d.id}`, { method: 'PUT', params: { id: d.id }, token: await staffToken('admin'), body });
    expect((await put({ notes: 'x' })).status).toBe(200);
    expect(await prisma.deviceAsset.findUnique({ where: { id: d.id } })).toMatchObject({ purchaseDate: new Date('2030-01-01') });
    expect((await put({ purchaseDate: null })).status).toBe(200);
    expect(await prisma.deviceAsset.findUnique({ where: { id: d.id } })).toMatchObject({ purchaseDate: null, warrantyExpiry: new Date('2031-01-01') });
  });
});
