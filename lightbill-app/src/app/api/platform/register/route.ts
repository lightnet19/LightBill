import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashSync } from 'bcryptjs';
import { getPlanById } from '@/lib/plans';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const rateLimitKey = getRateLimitKey(req, 'public_register');
    const rateLimitResult = checkRateLimit(rateLimitKey, 5, 60000);
    if (!rateLimitResult.success) {
      return NextResponse.json({ error: 'Terlalu banyak permintaan pendaftaran. Coba lagi nanti.' }, { status: 429 });
    }

    const body = await req.json();
    const {
      name,
      slug,
      address = '',
      phone = '',
      adminName,
      adminUsername,
      adminPassword,
      plan = 'trial'
    } = body;

    // Validation
    if (!name || !slug || !adminName || !adminUsername || !adminPassword) {
      return NextResponse.json({ error: 'Semua kolom wajib diisi.' }, { status: 400 });
    }

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '').trim();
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

    // Check staff username duplicate globally or per-tenant. Since Staff has @@unique([tenantId, username]), 
    // it's tenant-specific. But let's check duplicate within the same tenant context to be safe.
    const existingStaff = await prisma.staff.findFirst({
      where: { 
        username: adminUsername,
        tenant: { slug: cleanSlug }
      }
    });
    if (existingStaff) {
      return NextResponse.json({ error: `Username "${adminUsername}" sudah terdaftar di ISP ini.` }, { status: 400 });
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
          role: 'owner', // Default role for self-registered ISP creator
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

    return NextResponse.json({
      success: true,
      message: 'ISP Tenant berhasil didaftarkan.',
      tenantId: result.tenant.id,
      slug: result.tenant.slug,
      redirectUrl: `/t/${result.tenant.slug}/login`
    }, { status: 201 });

  } catch (error: any) {
    console.error('[Public Register POST Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem saat mendaftar.' }, { status: 500 });
  }
}
