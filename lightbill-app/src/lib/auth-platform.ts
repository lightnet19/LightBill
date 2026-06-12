import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';

export interface AuthPlatformAdmin {
  id: string;
  name: string;
  email: string;
  username: string;
  role: string; // "super_admin", "support"
}

export async function getAuthPlatformAdmin(request: Request): Promise<AuthPlatformAdmin | null> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const token = authHeader.slice(7);
    const payload = await verifyToken(token);
    if (!payload || payload.type !== 'platform') return null;

    const admin = await prisma.platformAdmin.findFirst({
      where: { id: payload.id, isActive: true },
    });
    if (!admin) return null;

    return {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      username: admin.username,
      role: admin.role,
    };
  } catch {
    return null;
  }
}

export function unauthorizedPlatform() {
  return Response.json({ error: 'Unauthorized Platform Admin' }, { status: 401 });
}
