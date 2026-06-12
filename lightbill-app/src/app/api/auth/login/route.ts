import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { compareSync } from 'bcryptjs';
import { signToken } from '@/lib/jwt';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const rateLimitKey = getRateLimitKey(req, 'login');
    const rateLimitResult = checkRateLimit(rateLimitKey, 10, 60000);
    if (!rateLimitResult.success) {
      return NextResponse.json({ error: 'Terlalu banyak percobaan login. Coba lagi nanti.' }, { status: 429 });
    }

    const { username, password, tenantSlug } = await req.json();
    if (!username || !password) {
      return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 });
    }

    // 1. Coba cari di PlatformAdmin (Super Admin) jika tidak ada tenantSlug
    if (!tenantSlug) {
      const admin = await prisma.platformAdmin.findFirst({
        where: {
          OR: [
            { username: username },
            { email: username }
          ],
          isActive: true
        }
      });

      if (admin && compareSync(password, admin.passwordHash)) {
        // Platform Admin Token
        const token = await signToken({
          id: admin.id,
          username: admin.username,
          role: admin.role,
          type: 'platform'
        }, '24h');

        const response = NextResponse.json({
          token,
          user: {
            id: admin.id,
            name: admin.name,
            username: admin.username,
            role: admin.role,
            isPlatformAdmin: true
          }
        });

        response.cookies.set('lnb_token', token, {
          path: '/',
          httpOnly: false,
          maxAge: 60 * 60 * 24, // 24 hours
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production'
        });

        return response;
      }
    }

    // 2. Cari Staff Tenant
    const staff = await prisma.staff.findFirst({
      where: {
        username,
        isActive: true,
        ...(tenantSlug ? { tenant: { slug: tenantSlug } } : {})
      },
      include: {
        tenant: {
          include: {
            subscription: true
          }
        }
      }
    });

    if (!staff || !compareSync(password, staff.passwordHash)) {
      return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 });
    }

    // Check if tenant is active
    if (!staff.tenant.isActive) {
      return NextResponse.json({ error: 'Layanan ISP Anda ditangguhkan. Silakan hubungi administrator.' }, { status: 403 });
    }

    // Check if subscription is suspended
    if (staff.tenant.subscription && staff.tenant.subscription.status === 'suspended') {
      return NextResponse.json({ error: 'Langganan Anda telah kedaluwarsa atau ditangguhkan.' }, { status: 403 });
    }

    // Generate JWT token
    const token = await signToken({
      id: staff.id,
      username: staff.username,
      role: staff.role,
      tenantId: staff.tenantId,
      tenantSlug: staff.tenant.slug,
      type: 'staff'
    }, '12h');

    // Buat log login
    await prisma.activityLog.create({
      data: {
        tenantId: staff.tenantId,
        staffId: staff.id,
        action: 'login',
        detail: `${staff.name} login sebagai ${staff.role}`,
      },
    });

    const response = NextResponse.json({
      token,
      user: {
        id: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        avatar: staff.avatar,
        tenantId: staff.tenantId,
        tenantName: staff.tenant.name,
        tenantSlug: staff.tenant.slug,
        isPlatformAdmin: false
      },
    });

    response.cookies.set('lnb_token', token, {
      path: '/',
      httpOnly: false,
      maxAge: 60 * 60 * 12, // 12 hours
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production'
    });

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Terjadi kesalahan server' }, { status: 500 });
  }
}
