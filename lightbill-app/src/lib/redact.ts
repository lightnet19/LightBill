import { Action, can, type PermissionSubject } from '@/lib/permissions';

/** Customer columns that are credentials or identity documents. */
const CUSTOMER_SECRET_FIELDS = ['pppoePass', 'idNumber'] as const;
/** Never returned by any staff API. */
const CUSTOMER_HIDDEN_FIELDS = ['portalPassword'] as const;

/**
 * Remove secret customer fields unless the caller may see them.
 * Works on a single record or an array; non-objects pass through unchanged.
 */
export function redactCustomer<T>(data: T, subject: PermissionSubject | string): T {
  const showSecrets = can(subject, Action.VIEW_CUSTOMER_SECRETS);
  const strip = (row: unknown) => {
    if (!row || typeof row !== 'object') return row;
    const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
    for (const f of CUSTOMER_HIDDEN_FIELDS) delete copy[f];
    if (!showSecrets) for (const f of CUSTOMER_SECRET_FIELDS) delete copy[f];
    return copy;
  };
  return (Array.isArray(data) ? data.map(strip) : strip(data)) as T;
}
