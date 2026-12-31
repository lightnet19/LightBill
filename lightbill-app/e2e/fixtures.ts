import fs from 'fs';
import path from 'path';
import { hashSync } from 'bcryptjs';
import prisma from '../src/lib/prisma';

/** Extra records beyond the demo seed. Run by e2e/prepare.ts. */
async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow();
  await prisma.tenant.update({ where: { id: tenant.id }, data: { paymentGateway: 'simulator' } });

  const reseller = await prisma.staff.create({
    data: { tenantId: tenant.id, name: 'Reseller E2E', username: 'reseller', role: 'reseller', passwordHash: hashSync('reseller123', 4) },
  });
  await prisma.mitra.create({
    data: { tenantId: tenant.id, name: 'Mitra E2E', phone: '081211110000', balance: 0, commissionRate: 0.1, staffId: reseller.id, slug: 'mitra-e2e' },
  });
  // Separate account for the 2FA flow so it does not affect other tests.
  await prisma.staff.create({
    data: { tenantId: tenant.id, name: 'Admin 2FA', username: 'admin2fa', role: 'admin', passwordHash: hashSync('admin2fa-pass', 4) },
  });

  const unpaid = await prisma.invoice.findFirstOrThrow({ where: { status: { not: 'lunas' } } });
  const router = await prisma.router.findFirstOrThrow();
  const customer = await prisma.customer.findFirstOrThrow({ where: { phone: { not: '' } }, orderBy: { id: 'asc' } });
  // Pays two months at once.
  await prisma.staff.create({
    data: { tenantId: tenant.id, name: 'Owner E2E', username: 'ownere2e', role: 'owner', passwordHash: hashSync('owner-e2e-pass', 4) },
  });
  const pkg = await prisma.package.findFirstOrThrow({ where: { tenantId: tenant.id } });
  const debtor = await prisma.customer.create({
    data: { tenantId: tenant.id, routerId: router.id, packageId: pkg.id, name: 'Penunggak E2E', phone: '081288880042', pppoeUser: 'debtor-e2e' },
  });
  const debts: string[] = [];
  for (const period of ['2025-01', '2025-02', '2025-03']) {
    debts.push((await prisma.invoice.create({
      data: { tenantId: tenant.id, customerId: debtor.id, period, amount: 100000, totalAmount: 100000, status: 'jatuh_tempo', dueDate: new Date(`${period}-20`) },
    })).id);
  }
  // A partner of a second ISP, which writes English.
  const abroad = await prisma.tenant.create({ data: { name: 'ISP Abroad', slug: 'isp-abroad', language: 'en', currency: 'USD' } });
  const partner = await prisma.staff.create({
    data: { tenantId: abroad.id, name: 'Partner Abroad', username: 'partner-abroad', role: 'reseller', passwordHash: hashSync('partner-abroad-pass', 4) },
  });
  await prisma.mitra.create({ data: { tenantId: abroad.id, name: 'Partner Abroad', phone: '081211110009', staffId: partner.id, slug: 'mitra-abroad' } });
  // An ISP on its first day: no customers, routers or packages yet.
  const fresh = await prisma.tenant.create({ data: { name: 'ISP Baru', slug: 'isp-baru' } });
  await prisma.staff.create({
    data: { tenantId: fresh.id, name: 'Owner Baru', username: 'ownerbaru', role: 'owner', passwordHash: hashSync('owner-baru-pass', 4) },
  });
  fs.writeFileSync(path.join(__dirname, '.tmp', 'ids.json'), JSON.stringify({
    tenantSlug: tenant.slug,
    unpaidInvoiceId: unpaid.id,
    routerId: router.id,
    debts,
    debtorId: debtor.id,
    customer: { identifier: customer.pppoeUser, phone: customer.phone },
  }, null, 2));
}

main().finally(() => prisma.$disconnect());
