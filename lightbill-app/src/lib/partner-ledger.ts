/** A line of a partner's balance history, as the partner reads it. */
export function ledgerState(description: string | null | undefined): 'pending' | 'rejected' | null {
  if (description?.startsWith('[PENDING]')) return 'pending';
  return description?.startsWith('[DITOLAK]') ? 'rejected' : null;
}

/** Without the customer's internal id, which staff need and a partner does not. */
export const ledgerText = (description: string | null | undefined): string => (description ?? '').replace(/ \(Ref: [^()]*\)$/, '');
