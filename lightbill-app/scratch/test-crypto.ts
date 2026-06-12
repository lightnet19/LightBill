import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { encrypt, decrypt } from '../src/lib/crypto';

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function testCrypto() {
  console.log('🧪 ========================================================');
  console.log('🧪 RUNNING ROUTER PASSWORD ENCRYPTION/DECRYPTION UAT');
  console.log('🧪 ========================================================\n');

  try {
    const tenant = await prisma.tenant.findFirst();
    if (!tenant) throw new Error('No tenant found. Run seeds first.');

    const originalPassword = 'super-secret-router-password-1234';
    const encryptedPassword = encrypt(originalPassword);

    console.log(`Original Password:  "${originalPassword}"`);
    console.log(`Encrypted Format:   "${encryptedPassword}"`);

    // Verify format iv:authTag:cipher
    const parts = encryptedPassword.split(':');
    if (parts.length === 3) {
      console.log('✅ Encryption format matches [iv]:[authTag]:[cipherText] layout.');
    } else {
      throw new Error('Encryption format incorrect');
    }

    const decrypted = decrypt(encryptedPassword);
    console.log(`Decrypted Password: "${decrypted}"`);

    if (decrypted === originalPassword) {
      console.log('✅ Encrypt/Decrypt round-trip matches perfectly!');
    } else {
      throw new Error('Decrypted text does not match original password');
    }

    // Now test database integration
    console.log('\n💾 Testing database integration...');
    const testRouter = await prisma.router.create({
      data: {
        tenantId: tenant.id,
        name: 'UAT Test Router Crypto',
        host: '10.0.0.99',
        username: 'admin',
        password: encryptedPassword,
        version: 'v7'
      }
    });

    console.log(`Saved Router ID: ${testRouter.id}`);
    console.log(`Raw DB Password: "${testRouter.password}"`);

    if (testRouter.password.includes(':') && testRouter.password !== originalPassword) {
      console.log('✅ Database successfully stored the password in its encrypted form.');
    } else {
      throw new Error('Database did not store password encrypted');
    }

    // Read back and decrypt
    const readRouter = await prisma.router.findUnique({
      where: { id: testRouter.id }
    });

    if (!readRouter) throw new Error('Failed to find saved router');
    const readDecrypted = decrypt(readRouter.password);
    console.log(`Retrieved and Decrypted from DB: "${readDecrypted}"`);

    if (readDecrypted === originalPassword) {
      console.log('✅ Retrieved password successfully decrypted to match original.');
    } else {
      throw new Error('Retrieved password decryption failed');
    }

    // Cleanup
    await prisma.router.delete({
      where: { id: testRouter.id }
    });
    console.log('🧹 Cleaned up UAT router.');

    console.log('\n🎉 ========================================================');
    console.log('🎉 CRYPTO UAT RESULT: ALL PASSED!');
    console.log('🎉 ========================================================');

  } catch (err: any) {
    console.error('\n❌ CRYPTO UAT FAILED:', err.message || err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

testCrypto();
