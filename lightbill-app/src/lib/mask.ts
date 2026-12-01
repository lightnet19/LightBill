/** "Ahmad Fauzi Rahman" -> "Ahmad F**** R*****" (first word kept). */
export function maskName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  return [first, ...rest.map((w) => w[0] + '*'.repeat(Math.max(1, w.length - 1)))].join(' ');
}
