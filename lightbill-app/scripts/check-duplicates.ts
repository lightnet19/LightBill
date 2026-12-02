/**
 * Lists customers that share a PPPoE username within one ISP.
 *
 *   npx tsx --env-file=.env scripts/check-duplicates.ts
 *
 * Migration 0004 adds a unique index on (tenantId, pppoeUser) and fails
 * while such duplicates exist. Run this before `npx prisma migrate deploy`;
 * for every group printed, give the extra customers a different PPPoE
 * username (or remove the stale record), then run it again until it
 * reports none. Exit code 1 means duplicates were found.
 */
import prisma from '../src/lib/prisma';

async function main() {
  const groups = await prisma.customer.groupBy({
    by: ['tenantId', 'pppoeUser'],
    where: { pppoeUser: { not: null } },
    _count: { _all: true },
    having: { pppoeUser: { _count: { gt: 1 } } },
  });

  if (groups.length === 0) {
    console.log('Tidak ada username PPPoE ganda. Migrasi aman dijalankan.');
    return;
  }

  console.log(`Ditemukan ${groups.length} username PPPoE yang dipakai lebih dari satu pelanggan:\n`);
  for (const g of groups) {
    const rows = await prisma.customer.findMany({
      where: { tenantId: g.tenantId, pppoeUser: g.pppoeUser },
      select: { id: true, name: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    console.log(`  ${g.pppoeUser}  (tenant ${g.tenantId})`);
    for (const r of rows) {
      console.log(`    - ${r.id}  ${r.name}  [${r.status}]  dibuat ${r.createdAt.toISOString().slice(0, 10)}`);
    }
  }
  console.log('\nUbah username PPPoE pelanggan tambahan (atau hapus data yang usang), lalu jalankan ulang skrip ini.');
  process.exitCode = 1;
}

main()
  .catch((err) => { console.error(err); process.exitCode = 2; })
  .finally(() => prisma.$disconnect());
