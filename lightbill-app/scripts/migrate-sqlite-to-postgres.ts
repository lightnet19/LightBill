/**
 * Move a Light.Bill installation from SQLite to PostgreSQL.
 *
 *   # 1. Create an empty PostgreSQL database and apply the migrations
 *   DATABASE_URL=postgresql://user:pass@host:5432/lightbill npx prisma migrate deploy
 *
 *   # 2. Rehearse (copies and verifies everything, then rolls back)
 *   npx tsx scripts/migrate-sqlite-to-postgres.ts \
 *     --from file:./prisma/dev.db --to postgresql://user:pass@host:5432/lightbill
 *
 *   # 3. Copy for real
 *   npx tsx scripts/migrate-sqlite-to-postgres.ts --from ... --to ... --apply
 *
 * Stop the application first so the SQLite file does not change during the
 * copy. Encrypted columns are copied unchanged, so keep the same
 * ENCRYPTION_KEY. See docs/DEPLOYMENT.md.
 */
import { migrateSqliteToPostgres, MigrationError } from '../src/lib/sqlite-to-postgres';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const from = arg('--from');
  const to = arg('--to');
  const apply = process.argv.includes('--apply');
  if (!from || !to) {
    console.error('Pemakaian: npx tsx scripts/migrate-sqlite-to-postgres.ts --from file:./prisma/dev.db --to postgresql://... [--apply]');
    process.exit(2);
  }
  if (!/^postgres(ql)?:\/\//.test(to)) {
    console.error('--to harus berupa URL postgresql://');
    process.exit(2);
  }

  console.log(apply ? 'Menyalin data (--apply)...' : 'Uji coba (tanpa --apply): data disalin lalu dibatalkan...');
  const result = await migrateSqliteToPostgres({ sqlitePath: from, postgresUrl: to, apply, log: console.log });
  console.log(`\n${result.tables.length} tabel, ${result.totalRows} baris disalin dan jumlahnya cocok.`);
  console.log(result.applied
    ? 'Selesai. Ganti DATABASE_URL di .env ke URL PostgreSQL, lalu jalankan ulang aplikasi.'
    : 'Uji coba berhasil, tidak ada yang disimpan. Jalankan ulang dengan --apply untuk menyalin.');
}

main().catch((err) => {
  console.error(err instanceof MigrationError ? `Gagal: ${err.message}` : err);
  process.exit(1);
});
