import { describe, it, expect, afterEach } from 'vitest';
import { environmentProblems, validateEnv } from '@/lib/env';
import { encrypt, decrypt, decryptOrNull, DecryptionError, isEncrypted } from '@/lib/crypto';

const strong = 'a'.repeat(40);
const goodEnv = { NODE_ENV: 'production', NEXTAUTH_SECRET: strong, ENCRYPTION_KEY: strong, CRON_SECRET: strong, DATABASE_URL: 'file:x.db' } as NodeJS.ProcessEnv;

describe('P5-1 startup environment validation', () => {
  it('accepts a complete production configuration', () => {
    expect(environmentProblems(goodEnv)).toEqual([]);
    expect(() => validateEnv(goodEnv)).not.toThrow();
  });
  it('refuses to start in production with missing, short or placeholder secrets', () => {
    expect(() => validateEnv({ ...goodEnv, ENCRYPTION_KEY: undefined })).toThrow(/ENCRYPTION_KEY/);
    expect(() => validateEnv({ ...goodEnv, CRON_SECRET: 'short' })).toThrow(/CRON_SECRET/);
    expect(() => validateEnv({ ...goodEnv, NEXTAUTH_SECRET: 'ganti-dengan-string-acak-64-karakter-xxxxxxxxxx' })).toThrow(/NEXTAUTH_SECRET/);
    expect(() => validateEnv({ ...goodEnv, AI_API_KEY: 'weak' })).toThrow(/AI_API_KEY/);
  });
  it('only warns outside production', () => {
    expect(() => validateEnv({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).not.toThrow();
  });
});

describe('P5-2 decrypt', () => {
  const saved = { key: process.env.ENCRYPTION_KEY, prev: process.env.ENCRYPTION_KEY_PREVIOUS };
  afterEach(() => {
    process.env.ENCRYPTION_KEY = saved.key;
    if (saved.prev === undefined) delete process.env.ENCRYPTION_KEY_PREVIOUS; else process.env.ENCRYPTION_KEY_PREVIOUS = saved.prev;
  });

  it('round-trips and leaves legacy plaintext unchanged', () => {
    const c = encrypt('router-secret');
    expect(isEncrypted(c)).toBe(true);
    expect(decrypt(c)).toBe('router-secret');
    expect(decrypt('plain-legacy')).toBe('plain-legacy');
  });
  it('throws instead of returning ciphertext when the key is wrong or data is tampered', () => {
    const c = encrypt('router-secret');
    const tampered = c.slice(0, -2) + (c.endsWith('00') ? '11' : '00');
    expect(() => decrypt(tampered)).toThrow(DecryptionError);
    process.env.ENCRYPTION_KEY = 'another-key-another-key-another-key';
    expect(() => decrypt(c)).toThrow(DecryptionError);
    expect(decryptOrNull(c)).toBeNull();
  });
  it('decrypts with ENCRYPTION_KEY_PREVIOUS after a key rotation', () => {
    const c = encrypt('router-secret');
    process.env.ENCRYPTION_KEY_PREVIOUS = saved.key;
    process.env.ENCRYPTION_KEY = 'rotated-key-rotated-key-rotated-key';
    expect(decrypt(c)).toBe('router-secret');
  });
});
