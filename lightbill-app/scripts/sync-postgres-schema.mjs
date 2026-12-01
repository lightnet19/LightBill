#!/usr/bin/env node
/**
 * Keep prisma/postgresql/schema.prisma identical to prisma/schema.prisma
 * except for the datasource provider. Prisma allows one provider per schema,
 * so PostgreSQL installs use this generated copy and its own migrations.
 *
 *   node scripts/sync-postgres-schema.mjs           # write the copy
 *   node scripts/sync-postgres-schema.mjs --check   # exit 1 if out of date (CI)
 *
 * After changing the schema, also add a PostgreSQL migration:
 *   DATABASE_URL=postgresql://... npx prisma migrate dev --name <change>
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'prisma', 'schema.prisma');
const target = join(root, 'prisma', 'postgresql', 'schema.prisma');

const HEADER = '// GENERATED from prisma/schema.prisma by scripts/sync-postgres-schema.mjs.\n// Do not edit by hand: change prisma/schema.prisma and run the script.\n\n';
const original = readFileSync(source, 'utf8');
const replaced = original.replace(/(datasource\s+db\s*\{[^}]*provider\s*=\s*)"sqlite"/, '$1"postgresql"');
if (replaced === original) {
  console.error('Could not find `provider = "sqlite"` in the datasource block of prisma/schema.prisma.');
  process.exit(1);
}
const expected = HEADER + replaced;

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (current !== expected) {
    console.error('prisma/postgresql/schema.prisma is out of date. Run: node scripts/sync-postgres-schema.mjs');
    process.exit(1);
  }
  console.log('PostgreSQL schema is in sync.');
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, expected);
  console.log('Wrote prisma/postgresql/schema.prisma');
}
