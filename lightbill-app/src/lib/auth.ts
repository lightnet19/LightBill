import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: string;
  tenantId: string;
  tenantActive?: boolean;
  tenantSlug?: string;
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
 * The key resolves to the first active admin staff of the first tenant
 * (same privilege as an admin login). If AI_API_KEY is not set, this
 * path is disabled and normal JWT auth applies.
 */
async function getAuthUserByApiKey(request: Request): Promise<AuthUser | null> {
  const aiKey = process.env.AI_API_KEY;
  if (!aiKey) return null; // AI API key disabled

  const headerKey = request.headers.get('x-ai-key');
  if (!headerKey) return null;

  // Constant-time compare to avoid timing attacks
  const a = Buffer.from(headerKey);
  const b = Buffer.from(aiKey);
  if (a.length !== b.length) return null;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (diff !== 0) return null;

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
    if (!payload) return null;

    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, isActive: true },
      include: {
        tenant: true
      }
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
    };
  } catch {
    return null;
  }
}

export function unauthorized() {
  return Response.json({ error: 'Unauthorized' }, { status: 401 });
}
