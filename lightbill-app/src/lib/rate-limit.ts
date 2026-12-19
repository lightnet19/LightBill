import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/client-ip';

/**
 * Fixed-window rate limiter.
 *
 * Keys are built only from values the client cannot choose freely: the
 * trusted client IP (lib/client-ip.ts) or an account identifier. Storage is
 * selected with RATE_LIMIT_STORE:
 *   memory (default) - per process; fine for a single VPS/PM2 instance
 *   db               - shared through the database; use on serverless or
 *                      when running several instances
 */
export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

interface Bucket { count: number; resetAt: number }

interface RateLimitStore {
  get(key: string): Promise<Bucket | null>;
  increment(key: string, windowMs: number): Promise<Bucket>;
  reset(key: string): Promise<void>;
}

class MemoryStore implements RateLimitStore {
  private buckets = new Map<string, Bucket>();

  private sweep(now: number) {
    if (this.buckets.size < 5000) return;
    for (const [k, v] of this.buckets) if (v.resetAt <= now) this.buckets.delete(k);
  }

  async get(key: string) {
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= Date.now()) return null;
    return { ...b };
  }

  async increment(key: string, windowMs: number) {
    const now = Date.now();
    this.sweep(now);
    let b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, b);
    }
    b.count += 1;
    return { ...b };
  }

  async reset(key: string) {
    this.buckets.delete(key);
  }
}

class DbStore implements RateLimitStore {
  async get(key: string) {
    const row = await prisma.rateLimitBucket.findUnique({ where: { key } });
    if (!row || row.resetAt.getTime() <= Date.now()) return null;
    return { count: row.count, resetAt: row.resetAt.getTime() };
  }

  async increment(key: string, windowMs: number) {
    const now = Date.now();
    const row = await prisma.rateLimitBucket.findUnique({ where: { key } });
    if (!row || row.resetAt.getTime() <= now) {
      const resetAt = new Date(now + windowMs);
      const saved = await prisma.rateLimitBucket.upsert({
        where: { key },
        create: { key, count: 1, resetAt },
        update: { count: 1, resetAt },
      });
      return { count: saved.count, resetAt: saved.resetAt.getTime() };
    }
    const saved = await prisma.rateLimitBucket.update({
      where: { key },
      data: { count: { increment: 1 } },
    });
    return { count: saved.count, resetAt: saved.resetAt.getTime() };
  }

  async reset(key: string) {
    await prisma.rateLimitBucket.deleteMany({ where: { key } });
  }
}

const globalStore = globalThis as unknown as { __lnbRateLimitStore?: RateLimitStore };
function store(): RateLimitStore {
  if (!globalStore.__lnbRateLimitStore) {
    globalStore.__lnbRateLimitStore = process.env.RATE_LIMIT_STORE === 'db' ? new DbStore() : new MemoryStore();
  }
  return globalStore.__lnbRateLimitStore;
}

/**
 * Like rateLimit, but always counted in the database, so the limit holds across
 * server processes whatever RATE_LIMIT_STORE says. For limits that protect money
 * (the AI agent's budget), where a per-process count could be exceeded N times over.
 */
export async function rateLimitShared(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const b = await new DbStore().increment(key, windowMs);
  return { success: b.count <= limit, limit, remaining: Math.max(0, limit - b.count), reset: b.resetAt };
}

/** Count one request against `key` and report whether it is within `limit`. */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const b = await store().increment(key, windowMs);
  return { success: b.count <= limit, limit, remaining: Math.max(0, limit - b.count), reset: b.resetAt };
}

/** Report whether `key` has already reached `limit`, without counting a request. */
export async function isRateLimited(key: string, limit: number): Promise<boolean> {
  const b = await store().get(key);
  return !!b && b.count >= limit;
}

/** Record a failed attempt (e.g. wrong password) against `key`. */
export async function recordFailure(key: string, windowMs: number): Promise<void> {
  await store().increment(key, windowMs);
}

/** Clear `key`, e.g. after a successful login. */
export async function resetRateLimit(key: string): Promise<void> {
  await store().reset(key);
}

/** Standard 429 response. */
export function tooManyRequests(result: Pick<RateLimitResult, 'reset'>, message = 'Batas request terlampaui. Silakan coba beberapa saat lagi.') {
  return Response.json(
    { error: message },
    { status: 429, headers: { 'Retry-After': Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)).toString() } }
  );
}

/**
 * Per-IP limit for an endpoint. Returns a 429 response when exceeded,
 * otherwise null.
 */
export async function limitByIp(req: Request, prefix: string, limit: number, windowMs: number): Promise<Response | null> {
  const result = await rateLimit(`${prefix}:ip:${getClientIp(req)}`, limit, windowMs);
  return result.success ? null : tooManyRequests(result);
}
