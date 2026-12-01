import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { Client } from 'pg';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  convertValue, orderTables, orderSelfReferencing, migrateSqliteToPostgres, MigrationError,
} from '@/lib/sqlite-to-postgres';

const APP_DIR = path.resolve(__dirname, '..');

describe('sqlite-to-postgres: value conversion and ordering', () => {
  it('converts SQLite storage formats to PostgreSQL values', () => {
    expect(convertValue(BigInt(1), 'boolean', 'x')).toBe(true);
    expect(convertValue(BigInt(0), 'boolean', 'x')).toBe(false);
    expect(convertValue('2026-03-04T05:06:07.089+00:00', 'timestamp', 'x')).toBe('2026-03-04T05:06:07.089');
    expect(convertValue('2026-03-04T12:06:07.089+07:00', 'timestamp', 'x')).toBe('2026-03-04T05:06:07.089');
    expect(convertValue(BigInt('1700000000123'), 'timestamp', 'x')).toBe('2023-11-14T22:13:20.123');
    expect(convertValue(BigInt('9007199254740993'), 'bigint', 'x')).toBe('9007199254740993');
    expect(convertValue(BigInt(42), 'integer', 'x')).toBe(42);
    expect(convertValue(1.5, 'double', 'x')).toBe(1.5);
    expect(convertValue(null, 'timestamp', 'x')).toBeNull();
    expect(() => convertValue('bukan tanggal', 'timestamp', 'T.c')).toThrow(MigrationError);
    expect(() => convertValue('ya', 'boolean', 'T.c')).toThrow(MigrationError);
  });

  it('orders tables parents first and rejects cycles', () => {
    const order = orderTables(['Invoice', 'Customer', 'Tenant'], [
      { child: 'Invoice', parent: 'Customer' },
      { child: 'Customer', parent: 'Tenant' },
      { child: 'Customer', parent: 'Customer' },
    ]);
    expect(order).toEqual(['Tenant', 'Customer', 'Invoice']);
    expect(() => orderTables(['A', 'B'], [{ child: 'A', parent: 'B' }, { child: 'B', parent: 'A' }])).toThrow(MigrationError);
  });

  it('orders self-referencing rows after the row they point to', () => {
    const rows = [
      { id: 'c', ref: 'b' }, { id: 'b', ref: 'a' }, { id: 'a', ref: null }, { id: 'x', ref: 'gone' },
    ];
    expect(orderSelfReferencing(rows, 'id', ['ref'], 'T').map((r) => r.id)).toEqual(['a', 'x', 'b', 'c']);
    expect(() => orderSelfReferencing([{ id: 'a', ref: 'b' }, { id: 'b', ref: 'a' }], 'id', ['ref'], 'T')).toThrow(MigrationError);
  });
});

/*
 * End to end against a real server. Runs in the CI "postgres" job, which
 * sets TEST_POSTGRES_URL; locally: TEST_POSTGRES_URL=postgresql://... npm test
 */
const PG_URL = process.env.TEST_POSTGRES_URL;

describe.skipIf(!PG_URL)('sqlite-to-postgres: full copy into PostgreSQL', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lnb-migrate-'));
  const sqlitePath = path.join(dir, 'source.db');
  let pg: Client;

  const deploy = (url: string) => execSync('npx prisma migrate deploy', {
    cwd: APP_DIR, env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe',
  });

  interface ColInfo { name: string; type: string; notnull: number; pk: number }
  interface FkInfo { table: string; from: string; to: string }

  /** Two rows in every table: A with every column set, B with nullables empty. */
  function fillEveryTable(db: Database.Database) {
    const tables = (db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations'",
    ).all() as { name: string }[]).map((r) => r.name);
    const fks = new Map(tables.map((t) => [t, db.prepare(`PRAGMA foreign_key_list("${t}")`).all() as FkInfo[]]));
    const order = orderTables(tables, tables.flatMap((t) => fks.get(t)!.map((f) => ({ child: t, parent: f.table }))));
    for (const table of order) {
      const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as ColInfo[];
      for (const [i, tag] of ['A', 'B'].entries()) {
        const row: Record<string, unknown> = {};
        for (const c of cols) {
          const fk = fks.get(table)!.find((f) => f.from === c.name);
          const type = c.type.toUpperCase();
          if (fk) {
            // Self reference: B points at A, A at nothing (or itself if required).
            if (fk.table === table) row[c.name] = tag === 'A' ? (c.notnull ? `${table}-A` : null) : `${table}-A`;
            else row[c.name] = `${fk.table}-${tag}`;
          } else if (tag === 'B' && !c.notnull && !c.pk) row[c.name] = null;
          else if (c.pk && type === 'TEXT') row[c.name] = `${table}-${tag}`;
          else if (type === 'BOOLEAN') row[c.name] = tag === 'A' ? 1 : 0;
          else if (type === 'DATETIME') row[c.name] = tag === 'A' ? '2026-03-04T05:06:07.089+00:00' : 1700000000123;
          else if (type === 'BIGINT') row[c.name] = tag === 'A' ? BigInt('9007199254740993') : BigInt(-5);
          else if (type === 'INTEGER') row[c.name] = i + 1;
          else if (type === 'REAL') row[c.name] = 1.5 + i;
          else row[c.name] = `${table}.${c.name}-${tag} "kutip" 'apostrof' ✓ 漢字`;
        }
        const names = Object.keys(row);
        db.prepare(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
          .run(...names.map((n) => row[n] as never));
      }
    }
    return tables;
  }

  /** Expected PostgreSQL ::text rendering of a SQLite value. */
  function expectedText(value: unknown, sqliteType: string): string | null {
    if (value === null) return null;
    const type = sqliteType.toUpperCase();
    if (type === 'BOOLEAN') return Number(value) ? 'true' : 'false';
    if (type === 'DATETIME') {
      const d = typeof value === 'bigint' || typeof value === 'number' ? new Date(Number(value)) : new Date(String(value));
      return d.toISOString().replace('T', ' ').replace('Z', '');
    }
    if (type === 'REAL') return String(Number(value));
    return String(value);
  }

  let tables: string[] = [];

  beforeAll(async () => {
    deploy(`file:${sqlitePath}`);
    const db = new Database(sqlitePath);
    db.defaultSafeIntegers(true);
    tables = fillEveryTable(db);
    db.close();

    pg = new Client({ connectionString: PG_URL });
    await pg.connect();
    await pg.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    deploy(PG_URL!);
  }, 180_000);

  afterAll(async () => {
    await pg?.end();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a dry run copies and verifies everything, then leaves the target empty', async () => {
    const result = await migrateSqliteToPostgres({ sqlitePath: `file:${sqlitePath}`, postgresUrl: PG_URL!, apply: false });
    expect(result.applied).toBe(false);
    expect(result.tables).toHaveLength(tables.length);
    expect(result.totalRows).toBe(tables.length * 2);
    const left = await pg.query('SELECT count(*)::int AS n FROM "Tenant"');
    expect(left.rows[0].n).toBe(0);
  });

  it('copies every row of every table exactly', async () => {
    const result = await migrateSqliteToPostgres({ sqlitePath: `file:${sqlitePath}`, postgresUrl: PG_URL!, apply: true });
    expect(result.applied).toBe(true);

    const db = new Database(sqlitePath, { readonly: true });
    db.defaultSafeIntegers(true);
    for (const table of tables) {
      const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as ColInfo[];
      const pk = cols.filter((c) => c.pk).map((c) => `"${c.name}"`).join(', ');
      const source = db.prepare(`SELECT * FROM "${table}" ORDER BY ${pk}`).all() as Record<string, unknown>[];
      const target = (await pg.query(
        `SELECT ${cols.map((c) => `"${c.name}"::text AS "${c.name}"`).join(', ')} FROM "${table}" ORDER BY ${pk}`,
      )).rows;
      const expected = source.map((r) => Object.fromEntries(cols.map((c) => [c.name, expectedText(r[c.name], c.type)])));
      expect(target, table).toEqual(expected);
    }
    db.close();
  });

  it('refuses a target that already holds data', async () => {
    await expect(migrateSqliteToPostgres({ sqlitePath: `file:${sqlitePath}`, postgresUrl: PG_URL!, apply: true }))
      .rejects.toThrow(/tidak kosong/);
  });

  it('refuses databases at different schema versions', async () => {
    await pg.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    deploy(PG_URL!);
    await pg.query(`DELETE FROM _prisma_migrations WHERE migration_name = '0003_staff_totp'`);
    await expect(migrateSqliteToPostgres({ sqlitePath: `file:${sqlitePath}`, postgresUrl: PG_URL!, apply: false }))
      .rejects.toThrow(/Versi skema berbeda/);
  }, 120_000);
});
