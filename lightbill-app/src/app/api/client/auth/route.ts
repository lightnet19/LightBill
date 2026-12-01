import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp, isRateLimited, recordFailure, resetRateLimit } from '@/lib/rate-limit';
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

    // Brute-force protection: all attempts per trusted client IP, and failed
    // attempts per account identifier (cannot be spoofed by the client).
    const limited = await limitByIp(req, 'client-login', 20, WINDOW_MS);
    if (limited) return limited;
    const accountKey = `client-login:id:${cleanIdentifier.toLowerCase()}`;
    if (await isRateLimited(accountKey, 5)) {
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
      await recordFailure(accountKey, WINDOW_MS);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }
    await resetRateLimit(accountKey);

    // Signed, expiring client session token (see lib/auth-client.ts)
    const token = await signClientToken(customer.id, customer.tenantId, customer.clientTokenVersion);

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
