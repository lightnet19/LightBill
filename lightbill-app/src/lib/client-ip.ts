/**
 * Resolve the client IP address from proxy headers in a way the client
 * cannot spoof, given how the deployment is set up:
 *
 *   TRUSTED_IP_HEADER  - a header set by your edge proxy that always contains
 *                        the client IP and is overwritten by it, e.g.
 *                        "x-real-ip" (Nginx), "cf-connecting-ip" (Cloudflare),
 *                        "x-vercel-forwarded-for" (Vercel). Takes precedence.
 *   TRUSTED_PROXY_HOPS - number of trusted proxies that append to
 *                        X-Forwarded-For (default 1). The client IP is the
 *                        entry that many positions from the right; anything
 *                        further left was supplied by the client.
 *
 * If the app is exposed directly with no proxy, set TRUSTED_PROXY_HOPS=0;
 * IP-based limits then fall back to a single shared bucket ("unknown"), and
 * per-account limits remain the main brute-force protection.
 */
export function getClientIp(req: Request): string {
  const header = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (header) {
    const value = req.headers.get(header)?.split(',')[0]?.trim();
    return value || 'unknown';
  }
  const hops = Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? '1', 10);
  if (!Number.isFinite(hops) || hops <= 0) return 'unknown';
  const chain = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (chain.length >= hops) return chain[chain.length - hops];
  return 'unknown';
}
