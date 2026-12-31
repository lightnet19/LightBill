import { phoneCore } from './phone-search';

/**
 * "Contains" filter for a search box. SQLite ignores upper and lower case by
 * itself; PostgreSQL has to be asked, or "budi" does not find "Budi".
 */
export function contains(text: string): { contains: string } {
  const url = process.env.DATABASE_URL || 'file:./dev.db';
  const sqlite = url.startsWith('file:') || url.startsWith('sqlite:'); // as in lib/prisma.ts
  // `mode` is unknown to the types of the SQLite client.
  return sqlite ? { contains: text } : ({ contains: text, mode: 'insensitive' } as { contains: string });
}

/** Filters for a phone column: as typed, and the same number written another way. */
export function phoneContains(text: string, country: string): { phone: { contains: string } }[] {
  const core = phoneCore(text, country);
  return [text, ...(core ? [core] : [])].map((t) => ({ phone: contains(t) }));
}
