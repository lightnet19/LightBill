import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp, isRateLimited, recordFailure, resetRateLimit } from '@/lib/rate-limit';
import { phonesMatch } from '@/lib/phone';
import { signClientToken } from '@/lib/auth-client';
import { sendLoginOtp, verifyLoginOtp, maskDestination } from '@/lib/client-otp';

const INVALID_CREDENTIALS = 'ID Pelanggan / PPPoE Username atau Nomor WhatsApp tidak cocok.';
const WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  try {
    const { identifier, phone, otp } = await req.json();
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
    // (the same PPPoE username may exist at another ISP on this server; the
    // phone number tells which one is logging in)
    const candidates = await prisma.customer.findMany({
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
    const customer = candidates.find((c) => phonesMatch(phone, c.phone, c.tenant.country));

    // Verify the full phone number after normalization (0812..., +62812..., 62812...).
    // Same response for unknown customer and wrong phone to prevent enumeration.
    if (!customer) {
      await recordFailure(accountKey, WINDOW_MS);
      return NextResponse.json({ error: INVALID_CREDENTIALS }, { status: 401 });
    }
    // Second factor (Tenant.clientLoginOtp): a code sent to the customer's
    // registered WhatsApp/Telegram/email. Without `otp` in the request a new
    // code is sent; with it, the code is checked.
    if (customer.tenant.clientLoginOtp) {
      if (typeof otp !== 'string' || !otp.trim()) {
        const sent = await sendLoginOtp(customer.id, customer.tenant.name);
        if (!sent.ok && sent.reason === 'undeliverable') {
          return NextResponse.json(
            { error: 'Kode verifikasi tidak dapat dikirim saat ini. Hubungi admin ISP Anda.' },
            { status: 503 }
          );
        }
        return NextResponse.json({
          otpRequired: true,
          channel: sent.ok ? sent.channel : undefined,
          destination: maskDestination(customer.phone),
          retryAfterSec: sent.retryAfterSec,
          message: sent.ok
            ? 'Kode verifikasi telah dikirim.'
            : `Kode sudah dikirim. Kirim ulang dalam ${sent.retryAfterSec} detik.`,
        });
      }
      const result = await verifyLoginOtp(customer.id, otp);
      if (result !== 'ok') {
        await recordFailure(accountKey, WINDOW_MS);
        const message = result === 'invalid'
          ? 'Kode verifikasi salah.'
          : result === 'too_many_attempts'
            ? 'Terlalu banyak kode salah. Minta kode baru.'
            : 'Kode verifikasi kedaluwarsa. Minta kode baru.';
        return NextResponse.json({ error: message, otpRequired: true }, { status: 401 });
      }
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
  } catch (err) {
    console.error('[Client Auth API Error]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem internal.' },
      { status: 500 }
    );
  }
}
