import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { compareSync } from 'bcryptjs';
import { signToken } from '@/lib/jwt';
import { limitByIp, isRateLimited, recordFailure, resetRateLimit } from '@/lib/rate-limit';

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_ACCOUNT = 5;

export async function POST(req: NextRequest) {
  try {
    const limited = await limitByIp(req, 'login', 10, 60000);
    if (limited) return limited;

    const { username, password } = await req.json();
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 });
    }

    // Per-account limit on failed attempts (independent of client IP).
    const accountKey = `login:user:${username.trim().toLowerCase()}`;
    if (await isRateLimited(accountKey, MAX_FAILURES_PER_ACCOUNT)) {
      return NextResponse.json(
        { error: 'Terlalu banyak percobaan login untuk akun ini. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    // Cari Staff Tenant
    const staff = await prisma.staff.findFirst({
      where: {
        username,
        isActive: true,
      },
      include: {
        tenant: true
      }
    });

    if (!staff || !compareSync(password, staff.passwordHash)) {
      await recordFailure(accountKey, FAILURE_WINDOW_MS);
      return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 });
    }
    await resetRateLimit(accountKey);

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
      httpOnly: true,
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
