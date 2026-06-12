import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('🧹 Starting Database Cleanup...');
  
  // Fetch all templates
  const templates = await prisma.template.findMany();
  console.log(`Found ${templates.length} templates in database.`);

  const seen = new Set<string>();
  const toKeep: string[] = [];
  const toDelete: string[] = [];

  // Sort by createdAt descending to keep the newest ones
  templates.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  for (const t of templates) {
    const key = `${t.tenantId}_${t.type}`;
    if (seen.has(key)) {
      toDelete.push(t.id);
    } else {
      seen.add(key);
      toKeep.push(t.id);
    }
  }

  console.log(`Keeping ${toKeep.length} templates.`);
  console.log(`Deleting ${toDelete.length} duplicate templates...`);

  if (toDelete.length > 0) {
    const result = await prisma.template.deleteMany({
      where: {
        id: { in: toDelete }
      }
    });
    console.log(`Successfully deleted ${result.count} duplicate templates.`);
  } else {
    console.log('No duplicates found to delete.');
  }
}

main()
  .catch(err => {
    console.error('Error cleaning up:', err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
