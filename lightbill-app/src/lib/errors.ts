/** Message of an unknown thrown value (catch clauses are `unknown`). */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try { return JSON.stringify(err); } catch { return String(err); }
}

/** A property of an unknown thrown value, e.g. `code` from Node/Prisma errors. */
export function errorProp(err: unknown, key: string): unknown {
  return err && typeof err === 'object' ? (err as Record<string, unknown>)[key] : undefined;
}
