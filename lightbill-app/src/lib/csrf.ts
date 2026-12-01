/**
 * CSRF defence for cookie-authenticated requests.
 *
 * Staff sessions travel in the HttpOnly `lnb_token` cookie, which the browser
 * attaches automatically, so a state-changing request must prove that it was
 * issued by our own pages. We use Fetch Metadata with an Origin fallback
 * (OWASP CSRF cheat sheet, "Fetch Metadata" and "Verifying Origin"):
 *
 *   - Safe methods (GET/HEAD/OPTIONS) are always allowed: they must not
 *     change state.
 *   - `Sec-Fetch-Site: same-origin` (sent by every current browser) passes;
 *     `cross-site` / `same-site` fail.
 *   - Without Fetch Metadata, the Origin (or Referer) host must equal the
 *     request host.
 *   - A cookie request with none of these headers is rejected: browsers
 *     always send at least Origin on unsafe methods, and non-browser clients
 *     authenticate with a Bearer token instead of the cookie.
 *
 * Bearer-token and X-AI-Key requests are not subject to this check because a
 * cross-site page cannot attach those headers.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestHosts(request: Request): string[] {
  const hosts = new Set<string>();
  try { hosts.add(new URL(request.url).host); } catch { /* ignore */ }
  const host = request.headers.get('host');
  if (host) hosts.add(host);
  // Behind a reverse proxy the public host is in X-Forwarded-Host.
  const fwd = request.headers.get('x-forwarded-host');
  if (fwd) fwd.split(',').forEach((h) => hosts.add(h.trim()));
  return [...hosts];
}

export function isSameOriginRequest(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';

  const source = request.headers.get('origin') || request.headers.get('referer');
  if (!source || source === 'null') return false;
  let sourceHost: string;
  try { sourceHost = new URL(source).host; } catch { return false; }
  return requestHosts(request).includes(sourceHost);
}
