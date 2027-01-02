import path from 'path';

export const TEST_DB_PATH = path.resolve(__dirname, '../.tmp/test.db');
export const TEST_DATABASE_URL = `file:${TEST_DB_PATH}`;
export const TEST_JWT_SECRET = 'test-jwt-secret-0123456789abcdef0123456789abcdef';
export const TEST_ENCRYPTION_KEY = 'test-encryption-key-0123456789abcdef';
export const TEST_CRON_SECRET = 'test-cron-secret-0123456789';
export const TEST_TENANT_SLUG = 'test-isp';

export const ROLES = ['owner', 'admin', 'noc', 'kasir', 'teknisi', 'kolektor', 'reseller'] as const;
export type Role = (typeof ROLES)[number];
