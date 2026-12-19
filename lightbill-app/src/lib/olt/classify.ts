/**
 * How an ONT is rated from its cached status and optical power. The OLT
 * health dashboard and the WhatsApp agent both use this, so a customer is
 * told the same thing staff see.
 */
export type OntLevel = 'online' | 'warning' | 'critical' | 'offline';

export function classifyOnt(status: string | null | undefined, rxPower: number | null, warn: number, crit: number): OntLevel {
  const s = status?.toLowerCase();
  if (s === 'offline' || s === 'los') return 'offline';
  if (rxPower === null) return 'offline';
  if (rxPower <= crit) return 'critical';
  if (rxPower <= warn) return 'warning';
  return 'online';
}
