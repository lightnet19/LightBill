import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { validateCustomerInput } from '@/lib/validation/customer';
import * as customersApi from '@/app/api/customers/route';
import * as register from '@/app/api/public/[tenantSlug]/register/route';
import * as isolir from '@/app/api/isolir/lookup/route';

describe('P3-8 customer input validation', () => {
  it('rejects names with line breaks or control characters, bad IP/MAC/phone/NIK', () => {
    const e = validateCustomerInput({
      name: 'Budi\n/system reset', ipAddress: '10.0.0.1/32 x', macAddress: 'zz', phone: '12', idNumber: '123',
    }, { country: 'ID' });
    expect(Object.keys(e).sort()).toEqual(['idNumber', 'ipAddress', 'macAddress', 'name', 'phone']);
  });
  it('accepts normal values', () => {
    expect(validateCustomerInput({ name: 'Siti Aminah', phone: '0812-3456-7890', ipAddress: '10.0.0.9', idNumber: '3201234567890001' }, { country: 'ID' })).toEqual({});
  });
  it('staff create rejects an injected name', async () => {
    const r = await call(customersApi.POST, '/api/customers', {
      token: await staffToken('admin'),
      body: { name: 'X"\n/user add name=x', routerId: FX.routerId, packageId: FX.packageId },
    });
    expect(r.status).toBe(400);
    expect(r.json.error).toContain('Nama');
  });
  it('staff update still works for unchanged legacy values', async () => {
    const c = await prisma.customer.create({
      data: { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Legacy', phone: 'n/a', status: 'active' },
    });
    const r = await call(customersApi.PUT, '/api/customers', {
      method: 'PUT', token: await staffToken('admin'),
      body: { id: c.id, name: 'Legacy', phone: 'n/a', status: 'nonaktif' },
    });
    expect(r.status).toBe(200);
  });
  it('public registration validates fields', async () => {
    const r = await call(register.POST, '/api/public/test-isp/register', {
      params: { tenantSlug: 'test-isp' }, headers: { 'x-forwarded-for': '192.0.2.170' },
      body: { nameKtp: 'Evil\nName', nickname: 'ev', phone: '081234567890', address: 'Jl. X', idNumber: '3201234567890001', packageId: FX.packageId },
    });
    expect(r.status).toBe(400);
  });
});

describe('P3-7 isolir manual lookup', () => {
  const lookup = (q: string, ip: string) => call(isolir.GET, `/api/isolir/lookup?${q}`, { headers: { 'x-forwarded-for': ip } });

  it('requires the last 4 phone digits', async () => {
    expect((await lookup('query=pppoe-isolir', '192.0.2.180')).json.found).toBe(false);
    expect((await lookup('query=pppoe-isolir&phone4=9999', '192.0.2.181')).json.found).toBe(false);
    const ok = await lookup('query=pppoe-isolir&phone4=0002', '192.0.2.182');
    expect(ok.json.found).toBe(true);
    expect(ok.json.customer.name).toBe('Budi I*****');
  });
  it('no longer searches by phone number alone', async () => {
    expect((await lookup('query=081234500002&phone4=0002', '192.0.2.183')).json.found).toBe(false);
  });
});
