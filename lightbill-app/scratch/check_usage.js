const { PrismaClient } = require('@prisma/client');
const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');
const path = require('path');

const dbPath = path.resolve(__dirname, '../dev.db');
const adapter = new PrismaBetterSqlite3({ url: `file:${dbPath}` });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("=== MONTHLY USAGE ===");
  const monthlyUsages = await prisma.monthlyUsage.findMany({
    include: {
      customer: {
        select: { name: true, pppoeUser: true }
      }
    }
  });
  console.log(JSON.stringify(monthlyUsages, (key, value) =>
    typeof value === 'bigint' ? value.toString() : value, 2));

  console.log("\n=== SESSION SNAPSHOTS ===");
  const snapshots = await prisma.customerSessionSnapshot.findMany({
    include: {
      customer: {
        select: { name: true }
      }
    }
  });
  console.log(JSON.stringify(snapshots, (key, value) =>
    typeof value === 'bigint' ? value.toString() : value, 2));

  console.log("\n=== BANDWIDTH LOGS ===");
  const bandwidthLogs = await prisma.bandwidthLog.findMany({
    take: 5,
    orderBy: { recordedAt: 'desc' }
  });
  console.log(JSON.stringify(bandwidthLogs, null, 2));
}

main()
  .catch(e => console.error(e))
  .finally(() => prisma.$disconnect());
