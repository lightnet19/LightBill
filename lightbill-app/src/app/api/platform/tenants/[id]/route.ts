import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { hashSync } from 'bcryptjs';
import { signToken } from '@/lib/jwt';
import { logPlatformAction } from '@/lib/platform-log';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id },
      include: {
        subscription: {
          include: {
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 10
            }
          }
        },
        _count: {
          select: {
            staff: true,
            customers: true,
            routers: true
          }
        }
      }
    });

    if (!tenant) {
      return NextResponse.json({ error: 'ISP Tenant tidak ditemukan.' }, { status: 404 });
    }

    const owner = await prisma.staff.findFirst({
      where: { tenantId: id, role: 'owner' },
      select: {
        id: true,
        name: true,
        username: true,
        isActive: true,
        createdAt: true
      }
    });

    return NextResponse.json({
      success: true,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        address: tenant.address,
        phone: tenant.phone,
        isActive: tenant.isActive,
        createdAt: tenant.createdAt,
        usage: {
          staff: tenant._count.staff,
          customers: tenant._count.customers,
          routers: tenant._count.routers
        },
        owner,
        subscription: tenant.subscription
      }
    });
  } catch (error: any) {
    console.error('[Platform Tenant ID GET Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    const body = await req.json();
    const {
      name,
      address,
      phone,
      isActive,
      subscription,
      resetOwnerPassword
    } = body;

    // Check tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id },
      include: { subscription: true }
    });

    if (!tenant) {
      return NextResponse.json({ error: 'ISP Tenant tidak ditemukan.' }, { status: 404 });
    }

    // Update Tenant base details
    await prisma.tenant.update({
      where: { id },
      data: {
        name: name !== undefined ? name : tenant.name,
        address: address !== undefined ? address : tenant.address,
        phone: phone !== undefined ? phone : tenant.phone,
        isActive: isActive !== undefined ? isActive : tenant.isActive
      }
    });

    // Update Subscription limits/presets if provided
    if (subscription && tenant.subscription) {
      await prisma.subscription.update({
        where: { id: tenant.subscription.id },
        data: {
          plan: subscription.plan !== undefined ? subscription.plan : tenant.subscription.plan,
          maxCustomers: subscription.maxCustomers !== undefined ? parseInt(subscription.maxCustomers) : tenant.subscription.maxCustomers,
          maxStaff: subscription.maxStaff !== undefined ? parseInt(subscription.maxStaff) : tenant.subscription.maxStaff,
          maxRouters: subscription.maxRouters !== undefined ? parseInt(subscription.maxRouters) : tenant.subscription.maxRouters,
          monthlyPrice: subscription.monthlyPrice !== undefined ? parseInt(subscription.monthlyPrice) : tenant.subscription.monthlyPrice,
          status: subscription.status !== undefined ? subscription.status : tenant.subscription.status,
          trialEndsAt: subscription.trialEndsAt !== undefined ? (subscription.trialEndsAt ? new Date(subscription.trialEndsAt) : null) : tenant.subscription.trialEndsAt,
          currentPeriodEnd: subscription.currentPeriodEnd !== undefined ? (subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd) : null) : tenant.subscription.currentPeriodEnd
        }
      });
    }

    // Reset Owner Password if requested
    if (resetOwnerPassword) {
      const owner = await prisma.staff.findFirst({
        where: { tenantId: id, role: 'owner' }
      });
      if (owner) {
        await prisma.staff.update({
          where: { id: owner.id },
          data: {
            passwordHash: hashSync(resetOwnerPassword, 10)
          }
        });
      }
    }

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: isActive === false && tenant.isActive === true ? 'suspend' : (isActive === true && tenant.isActive === false ? 'activate' : 'update_tenant'),
      targetId: id,
      targetType: 'tenant',
      details: { name, isActive, resetOwnerPassword: !!resetOwnerPassword }
    });

    return NextResponse.json({
      success: true,
      message: 'Data ISP Tenant berhasil diperbarui.'
    });
  } catch (error: any) {
    console.error('[Platform Tenant ID PUT Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id }
    });

    if (!tenant) {
      return NextResponse.json({ error: 'ISP Tenant tidak ditemukan.' }, { status: 404 });
    }

    // Since we set onDelete: Cascade on relations linked to Tenant,
    // deleting the Tenant will delete all Staff, Customers, Routers, Invoices, Subscriptions, etc.
    await prisma.tenant.delete({
      where: { id }
    });

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'delete_tenant',
      targetId: id,
      targetType: 'tenant',
      details: { name: tenant.name }
    });

    return NextResponse.json({
      success: true,
      message: `Tenant "${tenant.name}" beserta seluruh datanya telah berhasil dihapus secara permanen.`
    });
  } catch (error: any) {
    console.error('[Platform Tenant ID DELETE Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
