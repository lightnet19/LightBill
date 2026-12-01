/**
 * Encrypt router passwords that are still stored in plaintext
 * (installations created before credential encryption).
 *
 *   npx tsx scripts/encrypt-router-passwords.ts
 *
 * Requires the same ENCRYPTION_KEY as the running application.
 */
import prisma from '../src/lib/prisma';
import { encrypt } from '../src/lib/crypto';

const ENCRYPTED = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;

async function main() {
  if (!process.env.ENCRYPTION_KEY) {
    console.error('Set ENCRYPTION_KEY (the same value the application uses) before running this script.');
    process.exit(1);
  }
  const routers = await prisma.router.findMany({ select: { id: true, name: true, password: true } });
  let migrated = 0;
  for (const router of routers) {
    if (!router.password || ENCRYPTED.test(router.password)) continue;
    await prisma.router.update({ where: { id: router.id }, data: { password: encrypt(router.password) } });
    console.log(`Encrypted password for router "${router.name}"`);
    migrated++;
  }
  console.log(`Done. ${migrated} router(s) migrated.`);
}

main().finally(() => prisma.$disconnect());
