import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { hashSync } from 'bcryptjs';
import { PLANS, getPlanById } from '@/lib/plans';
import { logPlatformAction } from '@/lib/platform-log';

export async function GET(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  try {
    const tenants = await prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        subscription: true,
        _count: {
          select: {
            staff: true,
            customers: true,
            routers: true
          }
        }
      }
    });

    return NextResponse.json({
      success: true,
      tenants: tenants.map(t => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        address: t.address,
        phone: t.phone,
        isActive: t.isActive,
        createdAt: t.createdAt,
        staffCount: t._count.staff,
        customerCount: t._count.customers,
        routerCount: t._count.routers,
        subscription: t.subscription ? {
          plan: t.subscription.plan,
          maxCustomers: t.subscription.maxCustomers,
          maxStaff: t.subscription.maxStaff,
          maxRouters: t.subscription.maxRouters,
          monthlyPrice: t.subscription.monthlyPrice,
          status: t.subscription.status,
          trialEndsAt: t.subscription.trialEndsAt,
          currentPeriodEnd: t.subscription.currentPeriodEnd
        } : null
      }))
    });
  } catch (error: any) {
    console.error('[Platform Tenants GET Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  try {
    const body = await req.json();
    const {
      name,
      slug,
      address,
      phone,
      adminName,
      adminEmail,
      adminUsername,
      adminPassword,
      plan = 'trial'
    } = body;

    // Validation
    if (!name || !slug || !adminName || !adminUsername || !adminPassword) {
      return NextResponse.json({ error: 'Semua kolom bertanda wajib harus diisi.' }, { status: 400 });
    }

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (cleanSlug.length < 3) {
      return NextResponse.json({ error: 'Slug minimal 3 karakter alfanumerik.' }, { status: 400 });
    }

    // Check slug duplicate
    const existingTenant = await prisma.tenant.findUnique({
      where: { slug: cleanSlug }
    });
    if (existingTenant) {
      return NextResponse.json({ error: `Slug "${cleanSlug}" sudah digunakan oleh ISP lain.` }, { status: 400 });
    }

    // Check staff username duplicate
    const existingStaff = await prisma.staff.findFirst({
      where: { username: adminUsername }
    });
    if (existingStaff) {
      return NextResponse.json({ error: `Username "${adminUsername}" sudah digunakan.` }, { status: 400 });
    }

    // Load Plan preset limits
    const planPreset = getPlanById(plan);
    const trialDays = planPreset.trialDays;
    const trialEndsAt = trialDays > 0 ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null;

    // Database transaction to create Tenant, Owner Staff, and Subscription
    const result = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name,
          slug: cleanSlug,
          address,
          phone,
          isActive: true
        }
      });

      const staff = await tx.staff.create({
        data: {
          tenantId: tenant.id,
          name: adminName,
          username: adminUsername,
          passwordHash: hashSync(adminPassword, 10),
          role: 'owner',
          isActive: true
        }
      });

      const subscription = await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          plan: planPreset.id,
          maxCustomers: planPreset.maxCustomers,
          maxStaff: planPreset.maxStaff,
          maxRouters: planPreset.maxRouters,
          monthlyPrice: planPreset.price,
          status: planPreset.id === 'trial' ? 'trial' : 'active',
          trialEndsAt,
          currentPeriodStart: new Date(),
          currentPeriodEnd: trialEndsAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        }
      });

      return { tenant, staff, subscription };
    });

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'create_tenant',
      targetId: result.tenant.id,
      targetType: 'tenant',
      details: { name: result.tenant.name, slug: result.tenant.slug, plan: planPreset.id }
    });

    return NextResponse.json({
      success: true,
      message: 'ISP Tenant berhasil didaftarkan.',
      tenantId: result.tenant.id,
      slug: result.tenant.slug
    }, { status: 201 });

  } catch (error: any) {
    console.error('[Platform Tenants POST Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
