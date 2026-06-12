import { PrismaClient } from '@prisma/client';

async function test() {
  console.log('Testing PrismaClient instantiation with datasources option...');
  try {
    const prisma = new PrismaClient({
      datasources: {
        db: {
          url: 'file:./dev.db'
        }
      }
    });
    console.log('PrismaClient instantiated successfully!');
    const tenantCount = await prisma.tenant.count();
    console.log('Tenant count:', tenantCount);
    await prisma.$disconnect();
  } catch (err) {
    console.error('Error:', err);
  }
}

test();
