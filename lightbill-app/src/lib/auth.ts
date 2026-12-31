import { localeOf } from '@/lib/tenant-zone';
import { timingSafeEqual } from 'crypto';
import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';
import { Action, can, STAFF_ROLES } from '@/lib/permissions';
import { isSameOriginRequest } from '@/lib/csrf';
import { STAFF_COOKIE, needsTotpSetup } from '@/lib/staff-session';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: string;
  tenantId: string;
  /** The ISP's timezone, for every date calculation. */
  timezone: string;
  /** Where the ISP is, for phone numbers. */
  country: string;
  currency: string;
  tenantActive?: boolean;
  tenantSlug?: string;
  /** 'ai-agent' when authenticated with X-AI-Key. */
  actorType?: 'staff' | 'ai-agent';
  /** Explicit permission subset (AI agent key). Undefined = full role permissions. */
  permissions?: Action[];
}

/**
 * Permissions granted to the AI agent key. Configure with AI_API_PERMISSIONS:
 *   - unset / empty  -> read-only actions (VIEW_* and MONITOR_NETWORK)
 *   - "*"            -> every admin permission
 *   - "A,B,C"        -> the listed Action names (unknown names are ignored)
 * Owner-only actions are never available because the key acts as an admin.
 */
export function aiAgentPermissions(raw = process.env.AI_API_PERMISSIONS): Action[] | undefined {
  const value = (raw || '').trim();
  if (value === '*') return undefined;
  const all = Object.values(Action) as string[];
  if (!value) {
    return (all.filter(a => a.startsWith('VIEW_') || a === Action.MONITOR_NETWORK) as Action[])
      .filter(a => a !== Action.VIEW_CUSTOMER_SECRETS && a !== Action.VIEW_DEVICE_CREDENTIALS);
  }
  return value.split(',').map(v => v.trim()).filter(v => all.includes(v)) as Action[];
}

/**
 * AI Agent API Key authentication.
 *
 * Allows AI agents (Hermes/ARKA, n8n, scripts) to call the admin API without
 * going through the JWT login flow. Set `AI_API_KEY` in .env, then send:
 *
 *   GET /api/customers
 *   X-AI-Key: <AI_API_KEY>
 *
 * The key resolves to the first active admin staff of the tenant, limited to
 * the permissions in AI_API_PERMISSIONS (see aiAgentPermissions). If
 * AI_API_KEY is not set, this path is disabled and normal JWT auth applies.
 */
async function getAuthUserByApiKey(request: Request): Promise<AuthUser | null> {
  const aiKey = process.env.AI_API_KEY;
  if (!aiKey) return null; // AI API key disabled

  const headerKey = request.headers.get('x-ai-key');
  if (!headerKey) return null;

  const a = Buffer.from(headerKey);
  const b = Buffer.from(aiKey);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const staff = await prisma.staff.findFirst({
    where: { role: 'admin', isActive: true },
    include: { tenant: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!staff) return null;

  return {
    id: staff.id,
    name: staff.name,
    username: staff.username,
    role: staff.role,
    tenantId: staff.tenantId,
    ...localeOf(staff.tenant),
    tenantActive: true,
    tenantSlug: staff.tenant.slug,
    actorType: 'ai-agent',
    permissions: aiAgentPermissions(),
  };
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

/** API paths a session that still has to set up 2FA may use. */
const MFA_SETUP_PATHS = ['/api/auth/totp', '/api/auth/logout', '/api/auth/refresh'];

async function staffFromToken(token: string, request: Request): Promise<AuthUser | null> {
  try {
    const payload = await verifyToken(token);
    // Only staff tokens are accepted here. Customer-portal tokens are signed
    // with the same key but carry type 'client' and no staff id.
    if (!payload || payload.type !== 'staff' || typeof payload.id !== 'string' || !payload.id) return null;
    let path = '';
    try { path = new URL(request.url).pathname; } catch { /* ignore */ }
    const setupPathOnly = MFA_SETUP_PATHS.some((p) => path === p || path.startsWith(p + '/'));
    if (payload.mfaSetup === true && !setupPathOnly) return null;

    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, isActive: true },
      include: { tenant: true },
    });
    if (!staff) return null;
    // Sessions are revoked by bumping Staff.tokenVersion (logout everywhere,
    // password/role change, deactivation). Tokens issued before versioning
    // carry no `ver` and count as version 0.
    if ((typeof payload.ver === 'number' ? payload.ver : 0) !== staff.tokenVersion) return null;
    // Checked on every request (not only via the token claim), so existing
    // sessions are restricted as soon as an owner makes 2FA mandatory.
    if (needsTotpSetup(staff, staff.tenant) && !setupPathOnly) return null;

    return {
      id: staff.id,
      name: staff.name,
      username: staff.username,
      role: staff.role,
      tenantId: staff.tenantId,
      ...localeOf(staff.tenant),
      tenantActive: true,
      tenantSlug: staff.tenant.slug,
      actorType: 'staff',
    };
  } catch {
    return null;
  }
}

/**
 * Resolve the calling staff member from, in order:
 *   1. X-AI-Key (AI agent key),
 *   2. Authorization: Bearer <staff JWT> (scripts and API clients),
 *   3. the HttpOnly session cookie set at login (the web dashboard). Cookie
 *      sessions must pass the CSRF check for state-changing methods.
 */
export async function getAuthUser(request: Request): Promise<AuthUser | null> {
  const aiUser = await getAuthUserByApiKey(request);
  if (aiUser) return aiUser;

  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const user = await staffFromToken(authHeader.slice(7), request);
    if (user) return user;
  }

  const cookieToken = readCookie(request, STAFF_COOKIE);
  if (cookieToken) {
    if (!isSameOriginRequest(request)) return null;
    return staffFromToken(cookieToken, request);
  }
  return null;
}

export function unauthorized() {
  return Response.json({ error: 'Unauthorized' }, { status: 401 });
}

export function forbidden() {
  return Response.json({ error: 'Forbidden' }, { status: 403 });
}

export type GuardResult<T> =
  | { ok: true; user: T }
  | { ok: false; response: Response };

function isStaffRole(role: string | undefined): boolean {
  return (STAFF_ROLES as readonly string[]).includes((role || '').toLowerCase());
}

/**
 * Require a logged-in staff member (not a reseller) holding `action`.
 * Returns 401 when unauthenticated and 403 when the permission is missing.
 */
export async function requireStaff(request: Request, action: Action): Promise<GuardResult<AuthUser>> {
  const user = await getAuthUser(request);
  if (!user || !isStaffRole(user.role)) return { ok: false, response: unauthorized() };
  if (!can(user, action)) {
    console.warn(`[authz] denied ${action} for ${user.actorType ?? 'staff'}:${user.username} (${user.role}) ${request.method} ${new URL(request.url).pathname}`);
    return { ok: false, response: forbidden() };
  }
  return { ok: true, user };
}

/** Require any logged-in staff member (not a reseller), e.g. for own-profile endpoints. */
export async function requireAnyStaff(request: Request): Promise<GuardResult<AuthUser>> {
  const user = await getAuthUser(request);
  if (!user || !isStaffRole(user.role)) return { ok: false, response: unauthorized() };
  return { ok: true, user };
}

/** Require a logged-in reseller (partner portal). */
export async function requireReseller(request: Request): Promise<GuardResult<AuthUser>> {
  const user = await getAuthUser(request);
  if (!user || !can(user, Action.ACCESS_RESELLER_PORTAL)) return { ok: false, response: unauthorized() };
  return { ok: true, user };
}

/**
 * Owner-only actions (payment credentials, backup restore). Installations
 * without an active owner account (e.g. the default seed) let an admin-level
 * staff member act as owner until an owner exists. Never available to the
 * AI agent key.
 */
export async function canOwnerAction(user: AuthUser, action: Action): Promise<boolean> {
  if (can(user, action)) return true;
  if (user.actorType === 'ai-agent' || user.role !== 'admin') return false;
  const owners = await prisma.staff.count({ where: { tenantId: user.tenantId, role: 'owner', isActive: true } });
  return owners === 0;
}
