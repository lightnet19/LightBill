import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit } from '@/lib/rate-limit';
import { phonesMatch } from '@/lib/phone';
import { signClientToken } from '@/lib/auth-client';

const INVALID_CREDENTIALS = 'ID Pelanggan / PPPoE Username atau Nomor WhatsApp tidak cocok.';
const WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  try {
    const { identifier, phone } = await req.json();
    if (!identifier || !phone) {
      return NextResponse.json(
        { error: 'ID Pelanggan / PPPoE Username dan Nomor HP WhatsApp harus diisi.' },
        { status: 400 }
      );
    }

    if (typeof identifier !== 'string' || typeof phone !== 'string') {
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    // Clean inputs
    const cleanIdentifier = identifier.trim();

    // Brute-force protection: per account identifier (cannot be spoofed by the
    // client) and per source address.
    const ip = (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim();
    const idLimit = checkRateLimit(`client-login:id:${cleanIdentifier.toLowerCase()}`, 5, WINDOW_MS);
    const ipLimit = checkRateLimit(`client-login:ip:${ip}`, 20, WINDOW_MS);
    if (!idLimit.success || !ipLimit.success) {
      return NextResponse.json(
        { error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    // Search customer by ID or PPPoE username
    const customer = await prisma.customer.findFirst({
      where: {
        OR: [
          { id: cleanIdentifier },
          { pppoeUser: cleanIdentifier }
        ]
      },
      include: {
        tenant: true
      }
    });

    // Verify the full phone number after normalization (0812..., +62812..., 62812...).
    // Same response for unknown customer and wrong phone to prevent enumeration.
    if (!customer || !phonesMatch(phone, customer.phone)) {
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }

    // Signed, expiring client session token (see lib/auth-client.ts)
    const token = await signClientToken(customer.id, customer.tenantId);

    return NextResponse.json({
      success: true,
      token,
      customer: {
        id: customer.id,
        name: customer.name,
        pppoeUser: customer.pppoeUser,
        phone: customer.phone,
        status: customer.status,
        tenantName: customer.tenant.name,
        tenantSlug: customer.tenant.slug
      }
    });
  } catch (err: any) {
    console.error('[Client Auth API Error]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem internal.' },
      { status: 500 }
    );
  }
}
