import { describe, it, expect } from 'vitest';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';
import * as publicInvoices from '@/app/api/public/[tenantSlug]/invoices/route';

const lookup = (query: string, ip: string) =>
  call(publicInvoices.GET, `/api/public/test-isp/invoices?${query}`, {
    params: { tenantSlug: 'test-isp' },
    headers: { 'x-forwarded-for': ip },
  });

describe('P1-9 public invoice lookup', () => {
  it('requires a second factor', async () => {
    expect((await lookup(`customerId=${FX.customerActive}`, '192.0.2.101')).status).toBe(404);
  });
  it('accepts the last 4 digits of the registered phone', async () => {
    const r = await lookup(`customerId=${FX.customerPppoe}&phone4=0001`, '192.0.2.102');
    expect(r.status).toBe(200);
    expect(r.json.customer.name).toBe('Ahmad P********');
  });
  it('accepts an invoice ID of the same customer', async () => {
    const r = await lookup(`customerId=${FX.customerActive}&invoiceIds=${FX.invoiceUnpaid}`, '192.0.2.103');
    expect(r.status).toBe(200);
  });
  it('rejects an invoice ID of another customer', async () => {
    const r = await lookup(`customerId=${FX.customerActive}&invoiceIds=${FX.invoiceIsolir}`, '192.0.2.104');
    expect(r.status).toBe(404);
  });
  it('responds identically for unknown customers', async () => {
    const r = await lookup('customerId=nobody&phone4=0001', '192.0.2.105');
    expect(r.status).toBe(404);
  });
  it('locks an identifier after 5 wrong attempts', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await lookup(`customerId=pppoe-isolir&phone4=${1000 + i}`, `192.0.2.${110 + i}`)).status).toBe(404);
    }
    // correct digits are refused while locked
    expect((await lookup('customerId=pppoe-isolir&phone4=0002', '192.0.2.120')).status).toBe(429);
  });
});
