/**
 * Package speeds are typed by staff ("10 Mbps", "20M/10M"). RouterOS only
 * accepts "rx/tx" with k/M/G units, so convert before sending it; null when
 * the text is not a speed.
 */
export function toMikrotikRate(speed: string | null | undefined): string | null {
  if (!speed) return null;
  const parts = speed.trim().split('/');
  if (parts.length > 2) return null;
  const parsed = parts.map((p) => /^\s*(\d+)\s*([kmg]?)(?:bps|bit\/s|b)?\s*$/i.exec(p));
  if (parsed.some((m) => !m)) return null;
  const units = parsed.map((m) => m![2].toUpperCase());
  const lastUnit = units[units.length - 1];
  // "20/10 Mbps": the unit applies to both sides; a bare number means Mbps.
  const sides = parsed.map((m, i) => `${m![1]}${(units[i] || lastUnit || 'M').replace('K', 'k')}`);
  return sides.length === 2 ? sides.join('/') : `${sides[0]}/${sides[0]}`;
}

/** A package speed for customers: "20M/20M" already has its unit, "20" does not. */
export function speedLabel(speed: string | null | undefined): string {
  if (!speed) return '-';
  return /[a-z]/i.test(speed) ? speed : `${speed} Mbps`;
}
