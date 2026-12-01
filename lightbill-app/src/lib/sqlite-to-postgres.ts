/**
 * Copies every row of a Light.Bill SQLite database into an empty PostgreSQL
 * database that already has the PostgreSQL migrations applied
 * (`prisma/postgresql`). Used by scripts/migrate-sqlite-to-postgres.ts.
 *
 * - Reads with better-sqlite3 and writes with pg directly: the generated
 *   Prisma client is tied to one provider, and going around it also keeps
 *   encrypted columns byte-for-byte (no decrypt/re-encrypt).
 * - Refuses to run unless both databases have the same applied migrations
 *   and every table in the target is empty.
 * - Everything is written in one transaction. Row counts are compared
 *   before COMMIT; on any error or mismatch nothing is kept. A dry run does
 *   the full copy and verification, then rolls back.
 */
import Database from 'better-sqlite3';
import { Client } from 'pg';

export interface MigrateOptions {
  /** Path of the SQLite file (a `file:` prefix is accepted). */
  sqlitePath: string;
  /** postgresql:// connection string of the target database. */
  postgresUrl: string;
  /** Write for real. Without it the transaction is rolled back. */
  apply: boolean;
  log?: (line: string) => void;
}

export interface TableReport { table: string; rows: number }

export interface MigrateResult {
  applied: boolean;
  tables: TableReport[];
  totalRows: number;
}

export class MigrationError extends Error {}

type PgType = 'boolean' | 'timestamp' | 'bigint' | 'integer' | 'double' | 'text' | 'other';

interface Column { name: string; type: PgType }

const MIGRATIONS_TABLE = '_prisma_migrations';
/** Postgres caps a statement at 65535 bind parameters. */
const MAX_PARAMS = 60000;

const q = (ident: string) => `"${ident.replace(/"/g, '""')}"`;

function pgType(dataType: string): PgType {
  if (dataType === 'boolean') return 'boolean';
  if (dataType.startsWith('timestamp')) return 'timestamp';
  if (dataType === 'bigint') return 'bigint';
  if (dataType === 'integer' || dataType === 'smallint') return 'integer';
  if (dataType === 'double precision' || dataType === 'real' || dataType === 'numeric') return 'double';
  if (dataType === 'text' || dataType.startsWith('character')) return 'text';
  return 'other';
}

/**
 * SQLite value → value for a pg bind parameter of the column's type.
 * Integers arrive as BigInt (safeIntegers) so 64-bit counters keep every digit.
 */
export function convertValue(value: unknown, type: PgType, where: string): unknown {
  if (value === null || value === undefined) return null;
  switch (type) {
    case 'boolean':
      if (typeof value === 'bigint' || typeof value === 'number') return Number(value) !== 0;
      if (value === 'true' || value === 'false') return value === 'true';
      throw new MigrationError(`${where}: nilai boolean tidak dikenal (${String(value)})`);
    case 'timestamp': {
      // Prisma's SQLite driver adapter stores ISO text; older Prisma engines
      // stored Unix milliseconds.
      const date = typeof value === 'bigint' || typeof value === 'number'
        ? new Date(Number(value))
        : new Date(String(value));
      if (Number.isNaN(date.getTime())) throw new MigrationError(`${where}: tanggal tidak valid (${String(value)})`);
      // Prisma keeps UTC in "timestamp without time zone".
      return date.toISOString().replace('Z', '');
    }
    case 'bigint':
      return typeof value === 'bigint' ? value.toString() : String(value);
    case 'integer':
    case 'double':
      return typeof value === 'bigint' ? Number(value) : value;
    default:
      return typeof value === 'bigint' ? value.toString() : value;
  }
}

/** Parents before children; throws on a cycle between different tables. */
export function orderTables(tables: string[], edges: { child: string; parent: string }[]): string[] {
  const deps = new Map(tables.map((t) => [t, new Set<string>()]));
  for (const { child, parent } of edges) {
    if (child !== parent && deps.has(child) && deps.has(parent)) deps.get(child)!.add(parent);
  }
  const ordered: string[] = [];
  const done = new Set<string>();
  while (ordered.length < tables.length) {
    const ready = tables.filter((t) => !done.has(t) && [...deps.get(t)!].every((p) => done.has(p)));
    if (ready.length === 0) {
      const left = tables.filter((t) => !done.has(t));
      throw new MigrationError(`Siklus foreign key antar tabel: ${left.join(', ')}`);
    }
    for (const t of ready.sort()) { ordered.push(t); done.add(t); }
  }
  return ordered;
}

/** Rows of a self-referencing table, each after the row it points to. */
export function orderSelfReferencing<T extends Record<string, unknown>>(
  rows: T[], key: string, parentColumns: string[], table: string,
): T[] {
  const byId = new Map(rows.map((r) => [String(r[key]), r]));
  const placed = new Set<string>();
  const out: T[] = [];
  let pending = rows;
  while (pending.length) {
    const next: T[] = [];
    for (const row of pending) {
      const ready = parentColumns.every((c) => {
        const p = row[c];
        return p === null || p === undefined || placed.has(String(p)) || !byId.has(String(p)) || String(p) === String(row[key]);
      });
      if (ready) { out.push(row); placed.add(String(row[key])); } else next.push(row);
    }
    if (next.length === pending.length) {
      throw new MigrationError(`${table}: referensi baris membentuk siklus, tidak dapat diurutkan`);
    }
    pending = next;
  }
  return out;
}

function sqliteFile(path: string): string {
  return path.replace(/^(file|sqlite):/, '');
}

export async function migrateSqliteToPostgres(opts: MigrateOptions): Promise<MigrateResult> {
  const log = opts.log ?? (() => {});
  const sqlite = new Database(sqliteFile(opts.sqlitePath), { readonly: true, fileMustExist: true });
  sqlite.defaultSafeIntegers(true);
  const pg = new Client({ connectionString: opts.postgresUrl });
  await pg.connect();
  let inTransaction = false;

  try {
    // 1. Same schema version on both sides.
    const hasSqliteMigrations = sqlite
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(MIGRATIONS_TABLE);
    if (!hasSqliteMigrations) throw new MigrationError('Database SQLite tidak memiliki riwayat migrasi Prisma (_prisma_migrations).');
    const applied = (rows: { migration_name: string }[]) => rows.map((r) => r.migration_name).sort();
    const sqliteMigrations = applied(sqlite.prepare(
      `SELECT migration_name FROM ${MIGRATIONS_TABLE} WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    ).all() as { migration_name: string }[]);
    const pgHasMigrations = await pg.query("SELECT to_regclass('public._prisma_migrations') AS t");
    if (!pgHasMigrations.rows[0].t) {
      throw new MigrationError('Database PostgreSQL belum dimigrasi. Jalankan dulu: DATABASE_URL=<url postgres> npx prisma migrate deploy');
    }
    const pgMigrations = applied((await pg.query(
      `SELECT migration_name FROM ${MIGRATIONS_TABLE} WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    )).rows);
    if (sqliteMigrations.join() !== pgMigrations.join()) {
      throw new MigrationError(
        `Versi skema berbeda.\n  SQLite    : ${sqliteMigrations.join(', ')}\n  PostgreSQL: ${pgMigrations.join(', ')}\n` +
        'Jalankan "npx prisma migrate deploy" pada kedua database dengan versi Light.Bill yang sama.',
      );
    }

    // 2. Tables and columns.
    const sqliteTables = (sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> ?",
    ).all(MIGRATIONS_TABLE) as { name: string }[]).map((r) => r.name);
    const pgCols = await pg.query(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name <> $1 ORDER BY table_name, ordinal_position`,
      [MIGRATIONS_TABLE],
    );
    const columns = new Map<string, Column[]>();
    for (const r of pgCols.rows) {
      if (!columns.has(r.table_name)) columns.set(r.table_name, []);
      columns.get(r.table_name)!.push({ name: r.column_name, type: pgType(r.data_type) });
    }
    const missing = sqliteTables.filter((t) => !columns.has(t));
    if (missing.length) throw new MigrationError(`Tabel tidak ada di PostgreSQL: ${missing.join(', ')}`);
    for (const table of sqliteTables) {
      const srcCols = (sqlite.prepare(`PRAGMA table_info(${q(table)})`).all() as { name: string }[]).map((c) => c.name);
      const dstCols = new Set(columns.get(table)!.map((c) => c.name));
      const extra = srcCols.filter((c) => !dstCols.has(c));
      if (extra.length) throw new MigrationError(`${table}: kolom tidak ada di PostgreSQL: ${extra.join(', ')}`);
    }

    // 3. Target must be empty.
    const notEmpty: string[] = [];
    for (const table of columns.keys()) {
      const r = await pg.query(`SELECT EXISTS (SELECT 1 FROM ${q(table)}) AS has`);
      if (r.rows[0].has) notEmpty.push(table);
    }
    if (notEmpty.length) {
      throw new MigrationError(`Database PostgreSQL tidak kosong (${notEmpty.join(', ')}). Gunakan database baru yang hanya berisi hasil "prisma migrate deploy".`);
    }

    // 4. Insert order from the target's foreign keys.
    const fks = await pg.query(
      `SELECT tc.table_name AS child, ccu.table_name AS parent, kcu.column_name AS column
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
    );
    const edges = fks.rows as { child: string; parent: string; column: string }[];
    const order = orderTables(sqliteTables, edges);

    // 5. Copy.
    await pg.query('BEGIN');
    inTransaction = true;
    const report: TableReport[] = [];
    for (const table of order) {
      const srcCols = new Set((sqlite.prepare(`PRAGMA table_info(${q(table)})`).all() as { name: string }[]).map((c) => c.name));
      const cols = columns.get(table)!.filter((c) => srcCols.has(c.name));
      let rows = sqlite.prepare(`SELECT * FROM ${q(table)}`).all() as Record<string, unknown>[];
      const selfRefs = edges.filter((e) => e.child === table && e.parent === table).map((e) => e.column);
      if (selfRefs.length && rows.length) rows = orderSelfReferencing(rows, 'id', selfRefs, table);

      const perBatch = Math.max(1, Math.floor(MAX_PARAMS / cols.length));
      for (let i = 0; i < rows.length; i += perBatch) {
        const batch = rows.slice(i, i + perBatch);
        const params: unknown[] = [];
        const tuples = batch.map((row, r) => {
          const marks = cols.map((c) => {
            params.push(convertValue(row[c.name], c.type, `${table}.${c.name} (baris ${i + r + 1})`));
            return `$${params.length}`;
          });
          return `(${marks.join(', ')})`;
        });
        await pg.query(
          `INSERT INTO ${q(table)} (${cols.map((c) => q(c.name)).join(', ')}) VALUES ${tuples.join(', ')}`,
          params,
        );
      }
      report.push({ table, rows: rows.length });
      if (rows.length) log(`  ${table}: ${rows.length} baris`);
    }

    // 6. Verify before committing.
    for (const { table, rows } of report) {
      const r = await pg.query(`SELECT count(*)::int AS n FROM ${q(table)}`);
      if (r.rows[0].n !== rows) {
        throw new MigrationError(`${table}: jumlah baris tidak cocok (SQLite ${rows}, PostgreSQL ${r.rows[0].n})`);
      }
    }

    await pg.query(opts.apply ? 'COMMIT' : 'ROLLBACK');
    inTransaction = false;
    return {
      applied: opts.apply,
      tables: report,
      totalRows: report.reduce((s, t) => s + t.rows, 0),
    };
  } catch (err) {
    if (inTransaction) await pg.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    sqlite.close();
    await pg.end();
  }
}
