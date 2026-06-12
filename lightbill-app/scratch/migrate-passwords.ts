import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { encrypt } from '../src/lib/crypto';

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function migrate() {
  console.log('🏁 Starting Router Password Encryption Migration...');
  try {
    const routers = await prisma.router.findMany();
    let migratedCount = 0;

    for (const router of routers) {
      const parts = router.password.split(':');
      if (parts.length === 3) {
        console.log(`ℹ️ Router "${router.name}" already encrypted. Skipping.`);
        continue;
      }

      console.log(`🔒 Encrypting plaintext password for Router: "${router.name}"...`);
      const encrypted = encrypt(router.password);
      
      await prisma.router.update({
        where: { id: router.id },
        data: { password: encrypted }
      });
      migratedCount++;
    }

    console.log(`✅ Migration complete. Migrated ${migratedCount} router(s) to encrypted format.`);
  } catch (error) {
    console.error('❌ Migration failed:', error);
  } finally {
    await prisma.$disconnect();
  }
}

migrate();
