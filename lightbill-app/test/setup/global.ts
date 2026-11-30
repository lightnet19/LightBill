import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { TEST_DB_PATH, TEST_DATABASE_URL } from './constants';
import { seedFixtures } from './fixtures';

export default async function setup() {
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    fs.rmSync(TEST_DB_PATH + suffix, { force: true });
  }
  execSync('npx prisma db push', {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });
  await seedFixtures(TEST_DATABASE_URL);
}
