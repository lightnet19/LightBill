import { safeEqual } from '@/lib/payment/verify';
import { getClientIp } from '@/lib/client-ip';

/**
 * Authentication for the FreeRADIUS rlm_rest endpoints (/api/radius/*).
 *
 *   RADIUS_API_SECRET   - password FreeRADIUS sends with HTTP Basic auth
 *                         (configured by scripts/radius-setup.sh)
 *   RADIUS_ALLOWED_IPS  - optional comma-separated IPs of the FreeRADIUS
 *                         server(s); other sources are refused
 *   RADIUS_AUTH_ENFORCE - set to "false" only during an upgrade window to
 *                         accept unauthenticated requests (logged)
 *
 * In production the endpoints refuse requests when no secret is configured,
 * because they decide who gets network access.
 */
export function verifyRadiusRequest(req: Request): Response | null {
  const secret = process.env.RADIUS_API_SECRET;
  const enforce = process.env.RADIUS_AUTH_ENFORCE !== 'false';

  const allowed = (process.env.RADIUS_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(getClientIp(req))) {
    return Response.json({ 'Reply-Message': 'Forbidden' }, { status: 403 });
  }

  let authenticated = false;
  if (secret) {
    const header = req.headers.get('authorization') || '';
    if (header.startsWith('Basic ')) {
      const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
      const password = decoded.slice(decoded.indexOf(':') + 1);
      authenticated = decoded.includes(':') && safeEqual(password, secret);
    }
  }
  if (authenticated) return null;

  if (!enforce) {
    console.warn('[RADIUS] Unauthenticated request accepted because RADIUS_AUTH_ENFORCE=false');
    return null;
  }
  if (!secret && process.env.NODE_ENV !== 'production') {
    // Local development without FreeRADIUS credentials.
    return null;
  }
  return Response.json({ 'Reply-Message': 'Unauthorized' }, { status: 401 });
}

/**
 * Read an attribute from an rlm_rest JSON body. FreeRADIUS sends
 * {"User-Name": {"type": "string", "value": ["bob"]}}; plain
 * {"User-Name": "bob"} and camelCase aliases are accepted too.
 */
export function radiusAttr(body: Record<string, unknown>, ...names: string[]): string | undefined {
  for (const name of names) {
    const v = body[name];
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (typeof v === 'object' && 'value' in (v as object)) {
      const inner = (v as { value: unknown }).value;
      const first = Array.isArray(inner) ? inner[0] : inner;
      if (first !== undefined && first !== null) return String(first);
    }
  }
  return undefined;
}
