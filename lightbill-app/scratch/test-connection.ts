import prisma from '../src/lib/prisma';
import { getRouterClient } from '../src/lib/mikrotik';

async function testAll() {
  console.log('--- TESTING MIKROTIK CONNECTIONS FROM DB ---');
  try {
    const routers = await prisma.router.findMany();
    console.log(`Found ${routers.length} routers in database.`);

    for (const router of routers) {
      console.log(`\nTesting router: ${router.name} (${router.id})`);
      console.log(`- Host: ${router.host}:${router.port}`);
      console.log(`- Version: ${router.version}`);
      console.log(`- Bridge URL: ${router.bridgeUrl || 'N/A'}`);

      const client = getRouterClient(router);
      
      console.log('Sending ping request (timeout 5s)...');
      const pingStart = Date.now();
      const pingResult = await client.ping();
      console.log(`Ping result: ${pingResult} (took ${Date.now() - pingStart}ms)`);

      console.log('Sending getSystemResource request (timeout 10s)...');
      const resourceStart = Date.now();
      try {
        const resources = await client.getSystemResource();
        console.log('Success! Resources:', resources);
      } catch (err: any) {
        console.error(`Error fetching resources:`, err.message);
        if (err.stack) {
          console.error(`Stack trace:`, err.stack);
        }
      }
    }
  } catch (dbErr: any) {
    console.error('Database/Seeding error:', dbErr);
  } finally {
    await prisma.$disconnect();
  }
}

testAll();
