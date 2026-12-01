/**
 * Fresh database for the E2E run: migrations, demo seed and a few extra
 * records the tests need. Writes e2e/.tmp/ids.json for dynamic routes.
 *   npx tsx e2e/prepare.ts
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { E2E_DIR, SERVER_ENV } from './env';

fs.rmSync(E2E_DIR, { recursive: true, force: true });
fs.mkdirSync(E2E_DIR, { recursive: true });
const env = { ...process.env, ...SERVER_ENV, NODE_ENV: 'development' } as NodeJS.ProcessEnv;
const run = (cmd: string) => execSync(cmd, { stdio: 'inherit', env, cwd: path.resolve(__dirname, '..') });

run('npx prisma migrate deploy');
run('npx prisma db seed');
run('npx tsx e2e/fixtures.ts');
