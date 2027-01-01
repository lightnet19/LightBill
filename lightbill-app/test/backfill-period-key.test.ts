/** Only a month's subscription bill takes the period key: extra and by-days bills come on top of it. */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { EXTRA_BILL_NOTE } from '@/lib/billing';
import { TEST_DATABASE_URL } from './setup/constants';

const T = 'bk-isp';
const C = `${T}-c`;

async function wipe() {
  const where = { tenantId: T };
  await prisma.invoice.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.package.deleteMany({ where });
  await prisma.router.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

let output = '';

beforeAll(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'r', host: '10.0.0.1', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'p', speed: '10M/10M', price: 100000, profileName: 'p' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Budi', phone: '081200000001' } });
  const bill = (id: string, period: string, extra: object = {}) =>
    prisma.invoice.create({ data: { id: `${T}-${id}`, tenantId: T, customerId: C, period, amount: 1000, dueDate: new Date(), ...extra } });
  await bill('lama', '2026-01'); // an old monthly bill
  await bill('tambahan', '2026-02', { prorataNote: EXTRA_BILL_NOTE }); // alone in its month
  await bill('bulanan', '2026-03', { periodKey: '2026-03' });
  await bill('tambahan-2', '2026-03', { prorataNote: EXTRA_BILL_NOTE });
  await bill('per-hari', '2026-03', { prorataNote: 'Hari terpakai: ditagih 5 dari 31 hari' });
  await bill('ganda-a', '2026-04');
  await bill('ganda-b', '2026-04');
  output = execFileSync('npx', ['tsx', 'scripts/backfill-invoice-period-key.ts', '--apply'], {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    encoding: 'utf8',
  });
}, 60_000);

afterAll(wipe);

const key = async (id: string) => (await prisma.invoice.findUniqueOrThrow({ where: { id: `${T}-${id}` } })).periodKey;

describe('backfilling period keys', () => {
  it('marks an old monthly bill', async () => {
    expect(await key('lama')).toBe('2026-01');
  });

  it('leaves extra bills alone', async () => {
    expect(await key('tambahan')).toBeNull();
    expect(await key('tambahan-2')).toBeNull();
    expect(output).not.toContain(`${T}-tambahan`);
  });

  it('does not call the by-days bill of a billed month a duplicate', () => {
    expect(output).not.toContain(`${C}|2026-03`);
  });

  it('still reports two monthly bills for one month', async () => {
    expect(output).toContain(`${C}|2026-04`);
    expect(await key('ganda-a')).toBeNull();
  });
});
