const { PrismaClient } = require('@prisma/client');
const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');

const databaseUrl = 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Mencari reward orphan...');
  
  const allRewards = await prisma.referralReward.findMany({
    include: {
      beneficiary: { select: { tenantId: true } }
    }
  });

  const orphans = allRewards.filter(r =>
    r.beneficiary && r.beneficiary.tenantId !== r.tenantId
  );

  console.log(`Ditemukan ${orphans.length} reward orphan dari total ${allRewards.length}`);
  
  for (const r of orphans) {
    console.log(`  Menghapus: id=${r.id} | reward_tenantId=${r.tenantId} | customer_tenantId=${r.beneficiary.tenantId}`);
    await prisma.referralReward.delete({ where: { id: r.id } });
  }

  console.log('✅ Selesai. Database bersih.');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
