import { timingSafeEqual } from 'crypto';
import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';
import { Action, can, STAFF_ROLES } from '@/lib/permissions';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: string;
  tenantId: string;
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
    tenantActive: true,
    tenantSlug: staff.tenant.slug,
    actorType: 'ai-agent',
    permissions: aiAgentPermissions(),
  };
}

export async function getAuthUser(request: Request): Promise<AuthUser | null> {
  // 1) AI Agent API key (X-AI-Key header)
  const aiUser = await getAuthUserByApiKey(request);
  if (aiUser) return aiUser;

  // 2) Normal JWT Bearer token
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const token = authHeader.slice(7);
    
    const payload = await verifyToken(token);
    // Only staff tokens are accepted here. Customer-portal tokens are signed
    // with the same key but carry type 'client' and no staff id.
    if (!payload || payload.type !== 'staff' || typeof payload.id !== 'string' || !payload.id) return null;

    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, isActive: true },
      include: {
        tenant: true
      }
    });
    if (!staff) return null;
    // Sessions are revoked by bumping Staff.tokenVersion (logout everywhere,
    // password/role change, deactivation). Tokens issued before versioning
    // carry no `ver` and count as version 0.
    if ((typeof payload.ver === 'number' ? payload.ver : 0) !== staff.tokenVersion) return null;

    return {
      id: staff.id,
      name: staff.name,
      username: staff.username,
      role: staff.role,
      tenantId: staff.tenantId,
      tenantActive: true,
      tenantSlug: staff.tenant.slug,
      actorType: 'staff',
    };
  } catch {
    return null;
  }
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
