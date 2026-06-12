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
    
    // Ganti Base64 decoding dengan JWT verification
    const payload = await verifyToken(token);
    if (!payload) return null;

    // Handle platform admin
    if (payload.type === 'platform') {
      const tenantId = request.headers.get('x-tenant-id');
      if (!tenantId) return null;
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        include: { subscription: true }
      });
      if (!tenant) return null;

      const isTenantActive = tenant.isActive && (!tenant.subscription || tenant.subscription.status !== 'suspended');

      return {
        id: payload.id,
        name: 'Super Admin',
        username: payload.username || 'superadmin',
        role: 'admin', // Act as admin for tenant context
        tenantId: tenant.id,
        tenantActive: isTenantActive,
        tenantSlug: tenant.slug,
      };
    }

    const tenantId = request.headers.get('x-tenant-id') || payload.tenantId;
    if (!tenantId) return null;

    const staff = await prisma.staff.findFirst({
      where: { id: payload.id, tenantId: tenantId, isActive: true },
      include: {
        tenant: {
          include: {
            subscription: true
          }
        }
      }
    });
    if (!staff) return null;

    const isTenantActive = staff.tenant.isActive && (!staff.tenant.subscription || staff.tenant.subscription.status !== 'suspended');

    return {
      id: staff.id,
      name: staff.name,
      username: staff.username,
      role: staff.role,
      tenantId: staff.tenantId,
      tenantActive: isTenantActive,
      tenantSlug: staff.tenant.slug,
    };
  } catch {
    return null;
  }
}

export function unauthorized() {
  return Response.json({ error: 'Unauthorized' }, { status: 401 });
}
