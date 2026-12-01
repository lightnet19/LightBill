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

/** Roles that must use two-factor authentication when the ISP requires it. */
export const TOTP_REQUIRED_ROLES = ['owner', 'admin'];

/**
 * True when the ISP requires 2FA for this account's role and the account has
 * not set it up yet. Such sessions may only reach the 2FA setup endpoints.
 */
export function needsTotpSetup(
  staff: { role: string; totpEnabledAt?: Date | null },
  tenant: { requireAdminTotp?: boolean } | null | undefined,
): boolean {
  return !!tenant?.requireAdminTotp && TOTP_REQUIRED_ROLES.includes(staff.role) && !staff.totpEnabledAt;
}

/** Short-lived proof that the password step succeeded; exchanged for a session with a TOTP code. */
export function issueMfaChallenge(staff: { id: string; tokenVersion: number }) {
  return signToken({ type: 'staff_mfa', id: staff.id, ver: staff.tokenVersion }, '5m');
}

/**
 * Issue a staff session token. `authTime` (seconds since epoch) is the time of
 * the original password login and is carried over on refresh.
 */
export function issueStaffToken(
  staff: StaffForToken,
  authTime = Math.floor(Date.now() / 1000),
  opts: { mfaSetup?: boolean } = {},
) {
  return signToken({
    id: staff.id,
    username: staff.username,
    role: staff.role,
    tenantId: staff.tenantId,
    tenantSlug: staff.tenant?.slug,
    type: 'staff',
    ver: staff.tokenVersion,
    authTime,
    ...(opts.mfaSetup ? { mfaSetup: true } : {}),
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
