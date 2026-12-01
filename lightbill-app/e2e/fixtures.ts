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
  fs.writeFileSync(path.join(__dirname, '.tmp', 'ids.json'), JSON.stringify({
    tenantSlug: tenant.slug,
    unpaidInvoiceId: unpaid.id,
    routerId: router.id,
    customer: { identifier: customer.pppoeUser, phone: customer.phone },
  }, null, 2));
}

main().finally(() => prisma.$disconnect());
