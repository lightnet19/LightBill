/** The cards above the customer list count everyone, whatever the list is filtered to. */
import { describe, expect, it } from 'vitest';
import * as customers from '@/app/api/customers/route';
import prisma from '@/lib/prisma';
import { staffToken } from './helpers/auth';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';

describe('customer counts', () => {
  it('covers every customer of this ISP by status, ignoring search and filter', async () => {
    const token = await staffToken('owner');
    // Other files share the database and may have left everyone isolated.
    const sample = await prisma.customer.findFirstOrThrow({ where: { tenantId: FX.tenantId } });
    const extra = await prisma.customer.create({ data: { tenantId: FX.tenantId, routerId: sample.routerId, packageId: sample.packageId, name: 'Hitungan Aktif', phone: '081200099988', pppoeUser: 'hitungan-aktif', pppoePass: 'x', status: 'active' } });
    const res = await call(customers.GET, '/api/customers?counts=1&status=isolir&search=zzz', { token });
    expect(res.status).toBe(200);
    const where = { tenantId: FX.tenantId };
    expect(res.json).toEqual({
      all: await prisma.customer.count({ where }),
      active: await prisma.customer.count({ where: { ...where, status: 'active' } }),
      isolir: await prisma.customer.count({ where: { ...where, status: 'isolir' } }),
      nonaktif: await prisma.customer.count({ where: { ...where, status: 'nonaktif' } }),
    });
    expect(res.json.all).toBeGreaterThan(res.json.isolir);
    await prisma.customer.delete({ where: { id: extra.id } });
  });
});
