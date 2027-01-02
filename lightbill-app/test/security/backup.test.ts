import { describe, it, expect, beforeAll } from 'vitest';
import AdmZip from 'adm-zip';
import { hashSync } from 'bcryptjs';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import { TEST_TENANT_SLUG } from '../setup/constants';
import * as exportApi from '@/app/api/backup/export/route';
import * as restoreApi from '@/app/api/backup/restore/route';

let owner: string;
beforeAll(async () => {
  owner = await staffToken('owner');
});

const form = (file: File, fields: Record<string, string> = {}) => {
  const f = new FormData();
  f.set('file', file);
  f.set('mode', fields.mode ?? 'add');
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const restore = (f: FormData, token = owner) => call(restoreApi.POST, '/api/backup/restore', { method: 'POST', token, form: f });
const staffCsv = (rows: string[]) => new File([['id,name,username,passwordHash,role,isActive', ...rows].join('\n')], 'staff.csv');

describe('BUG-01 backup export', () => {
  it('produces a valid ZIP that restores cleanly (round trip)', async () => {
    const res = await exportApi.POST(new Request('http://test.local/api/backup/export', {
      method: 'POST',
      headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ modules: ['routers', 'packages', 'customers', 'invoices'] }),
    }));
    expect(res.status).toBe(200);
    const buf = Buffer.from(await res.arrayBuffer());
    const names = new AdmZip(buf).getEntries().map((e) => e.entryName).sort();
    expect(names).toEqual(['customers.csv', 'invoices.csv', 'manifest.json', 'packages.csv', 'routers.csv']);
    const r = await restore(form(new File([new Uint8Array(buf)], 'backup.zip')));
    expect(r.status).toBe(200);
    expect(r.json.errors).toEqual([]);
    expect(r.json.created).toBe(0); // everything already exists
  });
});

describe('P4-1 export contents and integrity', () => {
  const exportZip = async (token: string, body: Record<string, unknown>) => exportApi.POST(new Request('http://test.local/api/backup/export', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  it('omits staff password hashes by default and never exports portal passwords', async () => {
    const admin = await staffToken('admin');
    const res = await exportZip(admin, { modules: ['staff', 'customers'] });
    const zip = new AdmZip(Buffer.from(await res.arrayBuffer()));
    expect(zip.readAsText('staff.csv')).not.toContain('passwordHash');
    expect(zip.readAsText('staff.csv')).not.toContain('$2');
    expect(zip.readAsText('customers.csv').split('\n')[0]).not.toContain('portalPassword');
  });

  it('only the owner can include staff password hashes', async () => {
    expect((await exportZip(await staffToken('admin'), { modules: ['staff'], includeStaffPasswords: true })).status).toBe(403);
    const res = await exportZip(owner, { modules: ['staff'], includeStaffPasswords: true });
    expect(res.status).toBe(200);
    const zip = new AdmZip(Buffer.from(await res.arrayBuffer()));
    expect(zip.readAsText('staff.csv')).toContain('passwordHash');
  });

  it('restore rejects a backup whose file does not match the manifest', async () => {
    const res = await exportZip(owner, { modules: ['packages'] });
    const zip = new AdmZip(Buffer.from(await res.arrayBuffer()));
    zip.updateFile('packages.csv', Buffer.from(zip.readAsText('packages.csv').replace('Paket 10M', 'Paket Gratis')));
    const r = await restore(form(new File([new Uint8Array(zip.toBuffer())], 'backup.zip')));
    expect(r.status).toBe(400);
  });
});

describe('P1-8 staff import', () => {
  const hash = hashSync('Imported-123!', 4);

  it('rejects owner rows', async () => {
    const r = await restore(form(staffCsv([`imp-owner,Imp,imp-owner,${hash},owner,true`])));
    expect(r.status).toBe(400);
  });
  it('rejects unknown roles', async () => {
    const r = await restore(form(staffCsv([`imp-x,Imp,imp-x,${hash},root,true`])));
    expect(r.status).toBe(400);
  });
  it('creates accounts inactive with a random password unless passwords are restored explicitly', async () => {
    const r = await restore(form(staffCsv([`imp-a,Imp A,imp-a,${hash},kasir,true`])));
    expect(r.status).toBe(200);
    const s = await prisma.staff.findUnique({ where: { id: 'imp-a' } });
    expect(s?.isActive).toBe(false);
    expect(s?.passwordHash).not.toBe(hash);
  });
  it('keeps valid hashes when restoreStaffPasswords=true', async () => {
    const r = await restore(form(staffCsv([`imp-b,Imp B,imp-b,${hash},kasir,true`]), { restoreStaffPasswords: 'true' }));
    expect(r.status).toBe(200);
    const s = await prisma.staff.findUnique({ where: { id: 'imp-b' } });
    expect(s?.isActive).toBe(true);
    expect(s?.passwordHash).toBe(hash);
  });
  it('rejects malformed hashes when restoring passwords', async () => {
    const r = await restore(form(staffCsv(['imp-c,Imp C,imp-c,plaintext,kasir,true']), { restoreStaffPasswords: 'true' }));
    expect(r.status).toBe(400);
  });
  it('never overwrites owner accounts', async () => {
    const r = await restore(form(staffCsv([`${FX.staffId('owner')},Hijack,owner,${hash},admin,true`]), { mode: 'overwrite', restoreStaffPasswords: 'true' }));
    expect(r.status).toBe(200);
    const s = await prisma.staff.findUnique({ where: { id: FX.staffId('owner') } });
    expect(s?.role).toBe('owner');
    expect(s?.passwordHash).not.toBe(hash);
  });
});

describe('P1-8 reset mode and archive limits', () => {
  it('reset requires the tenant slug as confirmation', async () => {
    const csv = new File(['id,category,amount\nexp-1,Listrik,1000\n'], 'expenses.csv');
    expect((await restore(form(csv, { mode: 'reset' }))).status).toBe(400);
    expect((await restore(form(csv, { mode: 'reset', confirm: 'wrong' }))).status).toBe(400);
    expect((await restore(form(csv, { mode: 'reset', confirm: TEST_TENANT_SLUG }))).status).toBe(200);
  });
  it('reset of staff keeps owner accounts', async () => {
    // Money held by staff is history a reset refuses to drop; other files leave some.
    await prisma.cashEntry.deleteMany({ where: { tenantId: FX.tenantId } });
    const cash = await prisma.cashEntry.create({ data: { tenantId: FX.tenantId, staffId: FX.staffId('kasir'), kind: 'tagih', amount: 1, createdById: FX.staffId('kasir') } });
    expect((await restore(form(staffCsv([]), { mode: 'reset', confirm: TEST_TENANT_SLUG }))).status).toBe(409);
    await prisma.cashEntry.delete({ where: { id: cash.id } });
    const r = await restore(form(staffCsv([]), { mode: 'reset', confirm: TEST_TENANT_SLUG }));
    expect(r.status).toBe(200);
    expect(await prisma.staff.count({ where: { id: FX.staffId('owner') } })).toBe(1);
    // restore other fixture accounts for later tests
    for (const role of ['admin', 'noc', 'kasir', 'teknisi', 'kolektor', 'reseller']) {
      await prisma.staff.upsert({
        where: { id: FX.staffId(role) },
        update: {},
        create: { id: FX.staffId(role), tenantId: FX.tenantId, name: `Staff ${role}`, username: role, passwordHash: hashSync(FX.password, 4), role },
      });
    }
  });
  it('ignores unknown or path-traversal entries in a ZIP', async () => {
    const zip = new AdmZip();
    zip.addFile('../../etc/evil.sh', Buffer.from('rm -rf /'));
    zip.addFile('notes.txt', Buffer.from('hello'));
    const r = await restore(form(new File([new Uint8Array(zip.toBuffer())], 'backup.zip')));
    expect(r.status).toBe(400); // no known CSV files
  });
  it('rejects oversized entries', async () => {
    const zip = new AdmZip();
    zip.addFile('customers.csv', Buffer.alloc(51 * 1024 * 1024, 'a'));
    const r = await restore(form(new File([new Uint8Array(zip.toBuffer())], 'backup.zip')));
    expect(r.status).toBe(400);
  });
  it('rejects CSV files with unknown names', async () => {
    const r = await restore(form(new File(['a,b\n1,2\n'], 'evil.csv')));
    expect(r.status).toBe(400);
  });
});

describe('reset mode and records a backup does not hold', () => {
  const reset = (file: File) => restore(form(file, { mode: 'reset', confirm: TEST_TENANT_SLUG }));

  it('refuses when deleting staff would erase their salary history', async () => {
    const hash = hashSync('Imported-123!', 4);
    await prisma.staff.create({ data: { id: 'reset-paid', tenantId: FX.tenantId, name: 'Paid', username: 'reset-paid', passwordHash: hash, role: 'teknisi' } });
    await prisma.payroll.create({ data: { id: 'reset-payroll', tenantId: FX.tenantId, staffId: 'reset-paid', period: '2030-01', baseSalary: 1, totalAllowance: 0, totalIncentive: 0, totalDeduction: 0, netSalary: 1, status: 'PAID' } });
    try {
      const r = await reset(staffCsv([]));
      expect(r.status).toBe(409);
      expect(r.json.error).toContain('Timpa');
      expect(await prisma.payroll.count({ where: { id: 'reset-payroll' } })).toBe(1);
    } finally {
      await prisma.staff.deleteMany({ where: { id: 'reset-paid' } });
    }
  });

  it.each(['payment', 'proof'])('refuses when deleting bills would erase a %s record', async (kind) => {
    await prisma.customer.create({ data: { id: 'reset-cust', tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Reset' } });
    await prisma.invoice.create({ data: { id: 'reset-inv', tenantId: FX.tenantId, customerId: 'reset-cust', period: '2030-01', amount: 1000, status: 'lunas', dueDate: new Date('2030-01-10') } });
    if (kind === 'payment') {
      await prisma.paymentTransaction.create({ data: { tenantId: FX.tenantId, invoiceId: 'reset-inv', gateway: 'tripay', externalRef: 'reset-ref', amount: 1000, totalPaid: 1000, status: 'paid' } });
    } else {
      await prisma.manualPaymentVerification.create({ data: { tenantId: FX.tenantId, customerId: 'reset-cust', invoiceId: 'reset-inv', imageUrl: 'x.jpg', senderPhone: '0812', status: 'approved' } });
    }
    const invoices = new File(['id,customerId,period,amount,status,dueDate\n'], 'invoices.csv');
    try {
      const r = await reset(invoices);
      expect(r.status).toBe(409);
      expect(await prisma.invoice.count({ where: { id: 'reset-inv' } })).toBe(1);
    } finally {
      await prisma.paymentTransaction.deleteMany({ where: { invoiceId: 'reset-inv' } });
      await prisma.manualPaymentVerification.deleteMany({ where: { customerId: 'reset-cust' } });
      await prisma.invoice.deleteMany({ where: { id: 'reset-inv' } });
      await prisma.customer.deleteMany({ where: { id: 'reset-cust' } });
    }
  });
});
