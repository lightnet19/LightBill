import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { isEncrypted, encrypt } from '@/lib/crypto';
import { FX } from '../setup/fixtures';

const rawTenant = async (col: string) =>
  (await prisma.$queryRawUnsafe<Array<Record<string, string | null>>>(`SELECT "${col}" AS v FROM "Tenant" WHERE "id" = '${FX.tenantId}'`))[0].v;
const rawCustomer = async (id: string) =>
  (await prisma.$queryRawUnsafe<Array<{ v: string | null }>>(`SELECT "pppoePass" AS v FROM "Customer" WHERE "id" = '${id}'`))[0].v;

describe('P5-3 secrets encrypted at rest', () => {
  it('stores PPPoE passwords as ciphertext and reads them back as plaintext', async () => {
    const created = await prisma.customer.create({
      data: {
        tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Enkripsi Uji',
        phone: '081299990001', address: 'Jl. Sandi', pppoeUser: 'enc-user', pppoePass: 'rahasia-pppoe', status: 'active',
      },
    });
    expect(created.pppoePass).toBe('rahasia-pppoe');
    const stored = await rawCustomer(created.id);
    expect(stored).not.toBe('rahasia-pppoe');
    expect(isEncrypted(stored)).toBe(true);
    const c = await prisma.customer.findUnique({ where: { id: created.id } });
    expect(c?.pppoePass).toBe('rahasia-pppoe');
    await prisma.customer.delete({ where: { id: created.id } });
  });

  it('reads legacy plaintext PPPoE passwords (fixture rows predate encryption)', async () => {
    await prisma.$executeRawUnsafe(`UPDATE "Customer" SET "pppoePass" = 'pppoe-secret' WHERE "id" = '${FX.customerActive}'`);
    expect(await rawCustomer(FX.customerActive)).toBe('pppoe-secret');
    expect((await prisma.customer.findUnique({ where: { id: FX.customerActive } }))?.pppoePass).toBe('pppoe-secret');
  });

  it('decrypts through include and inside transactions', async () => {
    await prisma.customer.update({ where: { id: FX.customerActive }, data: { pppoePass: 'pppoe-secret' } });
    expect(isEncrypted(await rawCustomer(FX.customerActive))).toBe(true);
    const inv = await prisma.invoice.findUnique({ where: { id: FX.invoiceUnpaid }, include: { customer: true } });
    expect(inv?.customer.pppoePass).toBe('pppoe-secret');
    const viaTx = await prisma.$transaction(async (tx) => tx.customer.findUnique({ where: { id: FX.customerActive } }));
    expect(viaTx?.pppoePass).toBe('pppoe-secret');
  });

  it('encrypts tenant gateway secrets on update, upsert-style {set} and in transactions', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { midtransServerKey: 'SB-Mid-server-xyz', telegramBotToken: { set: '123:abc' } } });
    expect(isEncrypted(await rawTenant('midtransServerKey'))).toBe(true);
    expect(isEncrypted(await rawTenant('telegramBotToken'))).toBe(true);
    await prisma.$transaction(async (tx) => tx.tenant.update({ where: { id: FX.tenantId }, data: { emailSmtpPass: 'smtp-pass' } }));
    expect(isEncrypted(await rawTenant('emailSmtpPass'))).toBe(true);

    const t = await prisma.tenant.findUnique({ where: { id: FX.tenantId } });
    expect(t?.midtransServerKey).toBe('SB-Mid-server-xyz');
    expect(t?.telegramBotToken).toBe('123:abc');
    expect(t?.emailSmtpPass).toBe('smtp-pass');
    // midtransClientKey is public by design and stays plaintext.
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { midtransClientKey: 'SB-Mid-client' } });
    expect(await rawTenant('midtransClientKey')).toBe('SB-Mid-client');
  });

  it('does not double-encrypt values that are already ciphertext', async () => {
    const once = encrypt('already');
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { resendApiKey: once } });
    expect(await rawTenant('resendApiKey')).toBe(once);
    expect((await prisma.tenant.findUnique({ where: { id: FX.tenantId } }))?.resendApiKey).toBe('already');
  });

  it('still reads legacy plaintext rows', async () => {
    await prisma.$executeRawUnsafe(`UPDATE "Tenant" SET "xenditApiKey" = 'xnd_legacy_plain' WHERE "id" = '${FX.tenantId}'`);
    expect((await prisma.tenant.findUnique({ where: { id: FX.tenantId } }))?.xenditApiKey).toBe('xnd_legacy_plain');
  });

  it('honours select (only requested secrets are decrypted)', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { midtransServerKey: 'SB-Mid-server-xyz' } });
    const t = await prisma.tenant.findUnique({ where: { id: FX.tenantId }, select: { midtransServerKey: true } });
    expect(Object.keys(t ?? {})).toEqual(['midtransServerKey']);
    expect(t?.midtransServerKey).toBe('SB-Mid-server-xyz');
  });
});
