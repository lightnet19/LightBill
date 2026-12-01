/** Environment shared by the E2E database preparation and the server under test. */
import path from 'path';

export const E2E_PORT = 3210;
export const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
export const E2E_DIR = path.resolve(__dirname, '.tmp');
export const E2E_DB = `file:${path.join(E2E_DIR, 'e2e.db')}`;

export const SERVER_ENV: Record<string, string> = {
  DATABASE_URL: E2E_DB,
  NEXTAUTH_SECRET: 'e2e-nextauth-secret-0123456789abcdef0123',
  ENCRYPTION_KEY: 'e2e-encryption-key-0123456789abcdef01234',
  CRON_SECRET: 'e2e-cron-secret-0123456789abcd',
  SIMULATOR_SECRET: 'e2e-simulator-secret-0123456789',
  ENABLE_PAYMENT_SIMULATOR: 'true',
  RECEIPT_STORAGE_DIR: path.join(E2E_DIR, 'receipts'),
  // Each test context sends its own client address in this header, so the
  // per-IP login limit behaves as it would for separate users.
  TRUSTED_IP_HEADER: 'x-e2e-client',
  NEXT_PUBLIC_DEMO_MODE: 'false',
  MIKROTIK_SIMULATION: 'true',
};
