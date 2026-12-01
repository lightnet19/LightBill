import { signToken } from '@/lib/jwt';

export const STAFF_TOKEN_TTL = '12h';
export const STAFF_COOKIE = 'lnb_token';
/** A session may be refreshed for at most this long after the original login. */
export const MAX_SESSION_AGE_SECONDS = 7 * 24 * 60 * 60;

interface StaffForToken {
  id: string;
  username: string;
  role: string;
  tenantId: string;
  tokenVersion: number;
  tenant?: { slug: string } | null;
}

/**
 * Issue a staff session token. `authTime` (seconds since epoch) is the time of
 * the original password login and is carried over on refresh.
 */
export function issueStaffToken(staff: StaffForToken, authTime = Math.floor(Date.now() / 1000)) {
  return signToken({
    id: staff.id,
    username: staff.username,
    role: staff.role,
    tenantId: staff.tenantId,
    tenantSlug: staff.tenant?.slug,
    type: 'staff',
    ver: staff.tokenVersion,
    authTime,
  }, STAFF_TOKEN_TTL);
}

export function staffCookieOptions(maxAgeSeconds: number) {
  return {
    path: '/',
    httpOnly: true,
    maxAge: maxAgeSeconds,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
  };
}
