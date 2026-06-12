import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { signToken } from '@/lib/jwt';
import { logPlatformAction } from '@/lib/platform-log';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    // 1. Find the owner account of this tenant
    const owner = await prisma.staff.findFirst({
      where: { tenantId: id, role: 'owner', isActive: true },
      include: {
        tenant: true
      }
    });

    if (!owner) {
      return NextResponse.json({
        error: 'Tidak ditemukan akun Owner aktif untuk ISP ini untuk proses impersonate.'
      }, { status: 404 });
    }

    // 2. Generate a staff token representing the owner (valid for 1 hour)
    const token = await signToken({
      id: owner.id,
      username: owner.username,
      role: owner.role,
      tenantId: owner.tenantId,
      type: 'staff'
    }, '1h');

    // 3. Create audit log of impersonation
    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'impersonate',
      targetId: owner.tenantId,
      targetType: 'tenant',
      details: { ownerUsername: owner.username }
    });
    console.log(`[Platform Impersonate] Super Admin ${admin.username} logged into tenant ${owner.tenant.name} (${owner.tenantId}) as owner ${owner.username}`);

    return NextResponse.json({
      success: true,
      message: `Impersonasi berhasil. Mengalihkan ke dashboard ${owner.tenant.name}.`,
      token,
      user: {
        id: owner.id,
        name: owner.name,
        username: owner.username,
        role: owner.role,
        avatar: owner.avatar,
        tenantId: owner.tenantId,
        tenantName: owner.tenant.name,
        tenantSlug: owner.tenant.slug,
        isPlatformAdmin: false,
        isImpersonated: true // Flag to show they are impersonating
      }
    });
  } catch (error: any) {
    console.error('[Platform Impersonate Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
