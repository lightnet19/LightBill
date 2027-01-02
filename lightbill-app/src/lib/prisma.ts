import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Pool } from 'pg';
import { encrypt, decryptOrNull, isEncrypted } from '@/lib/crypto';

/**
 * The adapter declares 999 parameters per query, the limit of SQLite before
 * 3.32; the bundled SQLite takes 32766. Prisma cannot split a query that loads
 * sorted or limited related rows, so with 999 any such list (tickets with
 * their messages, customers with their bills) fails beyond ~1000 rows.
 */
class SqliteAdapter extends PrismaBetterSqlite3 {
  async connect() {
    const connection = await super.connect();
    const info = connection.getConnectionInfo?.();
    connection.getConnectionInfo = () => ({ supportsRelationJoins: false, ...info, maxBindValues: 32766 });
    return connection;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

let prismaBase: PrismaClient;

if (globalForPrisma.prisma) {
  prismaBase = globalForPrisma.prisma;
} else {
  const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
  if (databaseUrl.startsWith('file:') || databaseUrl.startsWith('sqlite:')) {
    const adapter = new SqliteAdapter({ url: databaseUrl });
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

/**
 * Columns holding third-party credentials or customer passwords. They are
 * encrypted with AES-256-GCM (lib/crypto.ts) on every write and decrypted on
 * every read through this client, including nested includes and
 * transactions. Legacy plaintext values are read as-is and encrypted the
 * next time they are written (or by scripts/reencrypt.ts).
 */
export const ENCRYPTED_FIELDS = {
  tenant: [
    'midtransServerKey', 'xenditApiKey', 'xenditCallbackToken', 'ocrSpaceApiKey',
    'tripayApiKey', 'tripayPrivateKey', 'duitkuApiKey', 'sumopodApiKey', 'sumopodWebhookSecret', 'telegramBotToken',
    'telegramWebhookSecret', 'emailSmtpPass', 'resendApiKey', 'churnAiApiKey', 'waApiKey', 'aiApiKey', 'vapidPrivateKey',
  ],
  customer: ['pppoePass'],
  customerRegistration: ['pppoePass'],
  staff: ['totpSecret', 'totpPendingSecret'],
} as const;

type AnyRecord = Record<string, unknown>;

function encryptFields(fields: readonly string[], data: unknown) {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) { data.forEach((d) => encryptFields(fields, d)); return; }
  const row = data as AnyRecord;
  for (const f of fields) {
    const v = row[f];
    if (typeof v === 'string' && v !== '' && !isEncrypted(v)) row[f] = encrypt(v);
    else if (v && typeof v === 'object' && typeof (v as AnyRecord).set === 'string') {
      const inner = (v as AnyRecord).set as string;
      if (inner !== '' && !isEncrypted(inner)) (v as AnyRecord).set = encrypt(inner);
    }
  }
}

/**
 * Query hooks shared by several models. Prisma types `args`/`query` per
 * model and operation; a helper reused across models can only see their
 * common shape, so the arguments are typed loosely on purpose.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic over models, see above
type QueryHook = { args: any; query: (args: any) => Promise<unknown> };

function encryptingQueries(fields: readonly string[]) {
  return {
    async create({ args, query }: QueryHook) { encryptFields(fields, args.data); return query(args); },
    async createMany({ args, query }: QueryHook) { encryptFields(fields, args.data); return query(args); },
    async update({ args, query }: QueryHook) { encryptFields(fields, args.data); return query(args); },
    async updateMany({ args, query }: QueryHook) { encryptFields(fields, args.data); return query(args); },
    async upsert({ args, query }: QueryHook) { encryptFields(fields, args.create); encryptFields(fields, args.update); return query(args); },
  };
}

function decryptingResults<F extends string>(fields: readonly F[]) {
  return Object.fromEntries(fields.map((f) => [f, {
    needs: { [f]: true },
    compute: (row: AnyRecord) => decryptOrNull(row[f] as string | null),
  }])) as Record<F, { needs: Record<F, true>; compute: (row: AnyRecord) => string | null }>;
}

/** For NOT NULL columns: an undecryptable value reads as '' (auth then fails closed). */
function decryptingRequiredResults<F extends string>(fields: readonly F[]) {
  return Object.fromEntries(fields.map((f) => [f, {
    needs: { [f]: true },
    compute: (row: AnyRecord) => decryptOrNull(row[f] as string) ?? '',
  }])) as Record<F, { needs: Record<F, true>; compute: (row: AnyRecord) => string }>;
}

const withReferralCodes = prismaBase.$extends({
  query: {
    customer: {
      async create({ args, query }: QueryHook) {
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

export const prisma = withReferralCodes
  .$extends({
    query: {
      tenant: encryptingQueries(ENCRYPTED_FIELDS.tenant),
      customer: encryptingQueries(ENCRYPTED_FIELDS.customer),
      customerRegistration: encryptingQueries(ENCRYPTED_FIELDS.customerRegistration),
      staff: encryptingQueries(ENCRYPTED_FIELDS.staff),
    },
  })
  .$extends({
    result: {
      tenant: decryptingResults(ENCRYPTED_FIELDS.tenant),
      customer: decryptingResults(ENCRYPTED_FIELDS.customer),
      customerRegistration: decryptingRequiredResults(ENCRYPTED_FIELDS.customerRegistration),
      staff: decryptingResults(ENCRYPTED_FIELDS.staff),
    },
  });

export default prisma;

/** The client passed to `prisma.$transaction(async (tx) => …)` callbacks. */
export type PrismaTx = Omit<typeof prisma, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>;
