import { say, isLanguage } from '@/lib/i18n';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import prisma from '@/lib/prisma';
import { sendNotification } from '@/lib/notification-service';

/**
 * One-time login codes for the customer portal.
 *
 * When a tenant enables `clientLoginOtp`, a customer who entered a matching
 * ID/PPPoE username and phone number receives a 6-digit code through the
 * normal notification routing (WhatsApp first, then Telegram/email). Only an
 * HMAC of the code is stored; a code is valid for 5 minutes, allows 5 wrong
 * guesses and is single-use. Sending is throttled per customer.
 */
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_MS = 60 * 1000;
export const OTP_MAX_PER_HOUR = 5;

function pepper(): string {
  const secret = process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('NEXTAUTH_SECRET is required');
  return secret || 'dev-only-otp-pepper';
}

export function hashOtp(customerId: string, code: string): string {
  return createHmac('sha256', pepper()).update(`${customerId}:${code}`).digest('hex');
}

export type OtpSendResult =
  | { ok: true; channel: 'whatsapp' | 'telegram' | 'email'; retryAfterSec: number }
  | { ok: false; reason: 'throttled'; retryAfterSec: number }
  | { ok: false; reason: 'undeliverable' };

/** Create and deliver a new code, invalidating earlier unused ones. */
export async function sendLoginOtp(customerId: string, tenantName: string): Promise<OtpSendResult> {
  const now = Date.now();
  const recent = await prisma.clientLoginOtp.findMany({
    where: { customerId, createdAt: { gt: new Date(now - 60 * 60 * 1000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (recent[0] && now - recent[0].createdAt.getTime() < OTP_RESEND_MS) {
    return { ok: false, reason: 'throttled', retryAfterSec: Math.ceil((OTP_RESEND_MS - (now - recent[0].createdAt.getTime())) / 1000) };
  }
  if (recent.length >= OTP_MAX_PER_HOUR) {
    const oldest = recent[recent.length - 1].createdAt.getTime();
    return { ok: false, reason: 'throttled', retryAfterSec: Math.ceil((oldest + 60 * 60 * 1000 - now) / 1000) };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { tenant: { select: { language: true } } } });
  const lang = isLanguage(customer?.tenant.language) ? customer.tenant.language : 'id';
  const text = say(lang,
    `Kode masuk portal pelanggan ${tenantName}: *${code}*\n\nBerlaku 5 menit. Jangan berikan kode ini kepada siapa pun, termasuk petugas.`,
    `Your ${tenantName} customer portal code: *${code}*\n\nIt is valid for 5 minutes. Do not give this code to anyone, including our staff.`);
  const delivery = await sendNotification(customerId, { subject: say(lang, `Kode masuk ${tenantName}`, `${tenantName} sign-in code`), text });
  if (!delivery.success || delivery.channelUsed === 'none') return { ok: false, reason: 'undeliverable' };

  await prisma.$transaction([
    prisma.clientLoginOtp.updateMany({ where: { customerId, consumedAt: null }, data: { consumedAt: new Date() } }),
    prisma.clientLoginOtp.create({
      data: { customerId, codeHash: hashOtp(customerId, code), channel: delivery.channelUsed, expiresAt: new Date(now + OTP_TTL_MS) },
    }),
  ]);
  return { ok: true, channel: delivery.channelUsed, retryAfterSec: OTP_RESEND_MS / 1000 };
}

export type OtpVerifyResult = 'ok' | 'invalid' | 'expired' | 'too_many_attempts';

/** Check a submitted code against the customer's latest unused code. */
export async function verifyLoginOtp(customerId: string, submitted: string): Promise<OtpVerifyResult> {
  const otp = await prisma.clientLoginOtp.findFirst({
    where: { customerId, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!otp || otp.expiresAt.getTime() < Date.now()) return 'expired';
  // Count the guess before looking at it, so guesses sent at once cannot all
  // slip in under the limit.
  const counted = await prisma.clientLoginOtp.updateMany({
    where: { id: otp.id, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count === 0) return 'too_many_attempts';

  const code = submitted.replace(/\D/g, '');
  const expected = Buffer.from(otp.codeHash, 'hex');
  const actual = Buffer.from(hashOtp(customerId, code), 'hex');
  const match = code.length === 6 && expected.length === actual.length && timingSafeEqual(expected, actual);

  if (!match) {
    const { attempts } = await prisma.clientLoginOtp.findUniqueOrThrow({ where: { id: otp.id }, select: { attempts: true } });
    return attempts >= OTP_MAX_ATTEMPTS ? 'too_many_attempts' : 'invalid';
  }
  // Consume atomically so a code cannot be used twice in parallel.
  const consumed = await prisma.clientLoginOtp.updateMany({
    where: { id: otp.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  return consumed.count === 1 ? 'ok' : 'expired';
}

/** "0812****7890" style hint so the customer knows where the code went. */
export function maskDestination(phone: string | null | undefined): string {
  const digits = (phone || '').split(/[,;/|]/)[0].replace(/\D/g, '');
  if (digits.length < 6) return '';
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}
