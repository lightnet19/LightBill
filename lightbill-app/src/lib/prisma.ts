import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Pool } from 'pg';

const globalForPrisma = globalThis as unknown as { prisma: any };

let prismaBase: PrismaClient;

if (globalForPrisma.prisma) {
  prismaBase = globalForPrisma.prisma;
} else {
  const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
  if (databaseUrl.startsWith('file:') || databaseUrl.startsWith('sqlite:')) {
    const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
    prismaBase = new PrismaClient({ adapter });
  } else {
    const pool = new Pool({ connectionString: databaseUrl });
    const adapter = new PrismaPg(pool);
    prismaBase = new PrismaClient({ adapter });
  }
  
  if (process.env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = prismaBase;
  }
}

export const prisma = prismaBase.$extends({
  query: {
    customer: {
      async create({ args, query }: { args: any; query: any }) {
        if (!args.data.referralCode) {
          const customerName = args.data.name || 'CUST';
          const cleanName = customerName
            .replace(/[^a-zA-Z0-9]/g, '')
            .substring(0, 4)
            .toUpperCase();
          
          let attempts = 0;
          let code = `LNB-${cleanName}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
          while (attempts < 10) {
            const exists = await prismaBase.customer.findUnique({
              where: { referralCode: code }
            });
            if (!exists) break;
            const newRandom = Math.random().toString(36).substring(2, 6).toUpperCase();
            code = `LNB-${cleanName}-${newRandom}`;
            attempts++;
          }
          args.data.referralCode = code;
        }
        return query(args);
      }
    }
  }
});

export default prisma;
