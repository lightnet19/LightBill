/** What a staff member earns for taking one bill's money. */
export function collectionFee(staff: { commissionType: string | null; commissionValue: number }, paid: number): number {
  if (staff.commissionType === 'flat') return Math.max(0, staff.commissionValue);
  if (staff.commissionType === 'percentage') return Math.round(paid * Math.min(100, Math.max(0, staff.commissionValue)) / 100);
  return 0;
}

/** The ways of paying that can be put in a collector's care; cash always is. */
export const HANDOVER_METHODS = ['tunai', 'transfer', 'qris'];
