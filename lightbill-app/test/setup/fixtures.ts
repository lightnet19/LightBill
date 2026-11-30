import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { hashSync } from 'bcryptjs';
import { ROLES, TEST_TENANT_SLUG } from './constants';

/** Deterministic IDs so tests can reference fixtures directly. */
export const FX = {
  tenantId: 'tenant-test',
  staffId: (role: string) => `staff-${role}`,
  password: 'Password-123!',
  routerId: 'router-test',
  packageId: 'pkg-test',
  hotspotPackageId: 'pkg-hotspot-test',
  customerActive: 'cust-active',
  customerIsolir: 'cust-isolir',
  customerPhone: '081234500001',
  customerPppoe: 'pppoe-active',
  invoiceUnpaid: 'inv-unpaid',
  invoiceIsolir: 'inv-isolir',
  mitraId: 'mitra-test',
  oltId: 'olt-test',
};

export async function seedFixtures(databaseUrl: string) {
  const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databaseUrl }) });
  try {
    await prisma.tenant.create({
      data: { id: FX.tenantId, name: 'Test ISP', slug: TEST_TENANT_SLUG, phone: '081200000000', paymentGateway: 'none' },
    });

    const hash = hashSync(FX.password, 4);
    for (const role of ROLES) {
      await prisma.staff.create({
        data: { id: FX.staffId(role), tenantId: FX.tenantId, name: `Staff ${role}`, username: role, passwordHash: hash, role },
      });
    }

    await prisma.router.create({
      data: {
        id: FX.routerId, tenantId: FX.tenantId, name: 'Router Test', host: '192.0.2.1',
        username: 'admin', password: 'router-secret', connectionMode: 'simulation', syncToken: 'sync-token-test',
      },
    });

    await prisma.package.create({
      data: { id: FX.packageId, tenantId: FX.tenantId, name: 'Paket 10M', price: 100000, speed: '10M/10M', profileName: 'default' },
    });
    await prisma.package.create({
      data: { id: FX.hotspotPackageId, tenantId: FX.tenantId, name: 'Voucher 1 Hari', price: 5000, speed: '2M/2M', profileName: 'hs-1d', type: 'hotspot', validDays: 1 },
    });

    await prisma.customer.create({
      data: {
        id: FX.customerActive, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId,
        name: 'Ahmad Pelanggan', phone: FX.customerPhone, address: 'Jl. Uji No. 1',
        pppoeUser: FX.customerPppoe, pppoePass: 'pppoe-secret', status: 'active',
      },
    });
    await prisma.customer.create({
      data: {
        id: FX.customerIsolir, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId,
        name: 'Budi Isolir', phone: '081234500002', address: 'Jl. Uji No. 2',
        pppoeUser: 'pppoe-isolir', pppoePass: 'pppoe-secret-2', status: 'isolir', ipAddress: '10.10.0.2',
      },
    });

    const due = new Date(Date.now() + 3 * 86400000);
    await prisma.invoice.create({
      data: { id: FX.invoiceUnpaid, tenantId: FX.tenantId, customerId: FX.customerActive, period: '2026-11', amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: due },
    });
    await prisma.invoice.create({
      data: { id: FX.invoiceIsolir, tenantId: FX.tenantId, customerId: FX.customerIsolir, period: '2026-10', amount: 100000, totalAmount: 100000, status: 'jatuh_tempo', dueDate: due },
    });

    await prisma.mitra.create({
      data: { id: FX.mitraId, tenantId: FX.tenantId, name: 'Mitra Test', phone: '081200000009', balance: 50000, commissionRate: 0.1, staffId: FX.staffId('reseller'), slug: 'mitra-test' },
    });
  } finally {
    await prisma.$disconnect();
  }
}
