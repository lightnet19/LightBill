/** True when a Prisma call failed on a unique constraint (P2002). */
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

/** True when a record cannot be deleted because others still refer to it (P2003). */
export function isStillReferenced(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2003';
}

/** True when the record to change or delete no longer exists (P2025). */
export function isGone(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025';
}
