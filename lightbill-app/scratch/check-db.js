const { PrismaClient } = require('@prisma/client');
const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('=== Bandwidth Log Count ===');
  const logCount = await prisma.bandwidthLog.count();
  console.log('Total Bandwidth Logs:', logCount);

  console.log('\n=== Session Snapshots ===');
  const snapshots = await prisma.customerSessionSnapshot.findMany({
    include: { customer: true }
  });
  console.log(`Total Snapshots: ${snapshots.length}`);
  snapshots.slice(0, 3).forEach(s => {
    console.log(`- Customer: ${s.customer.name}, Session: ${s.sessionId}, In: ${s.bytesIn.toString()}, Out: ${s.bytesOut.toString()}`);
  });

  console.log('\n=== Monthly Usages ===');
  const usages = await prisma.monthlyUsage.findMany({
    include: { customer: true }
  });
  console.log(`Total Monthly Usage Records: ${usages.length}`);
  usages.slice(0, 3).forEach(u => {
    console.log(`- Customer: ${u.customer.name}, Month: ${u.month}/${u.year}, Total In: ${(Number(u.totalBytesIn) / (1024*1024*1024)).toFixed(4)} GiB, Total Out: ${(Number(u.totalBytesOut) / (1024*1024*1024)).toFixed(4)} GiB`);
  });
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
