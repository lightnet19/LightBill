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

export async function getAuthUser(request: Request): Promise<AuthUser | null> {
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
