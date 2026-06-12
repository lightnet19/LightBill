import { NextRequest } from 'next/server';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const cache = new Map<string, RateLimitRecord>();

export function getRateLimitKey(req: NextRequest, prefix: string): string {
  // 1. Check for x-tenant-id header (from middleware)
  const tenantIdHeader = req.headers.get('x-tenant-id');
  if (tenantIdHeader) {
    return `${prefix}:tenant:${tenantIdHeader}`;
  }

  // 2. Try to get token from headers or cookies and extract tenantId
  let token = '';
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  } else {
    token = req.cookies.get('lnb_token')?.value || '';
  }

  if (token) {
    try {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (payload?.tenantId) {
          return `${prefix}:tenant:${payload.tenantId}`;
        }
      }
    } catch (e) {
      // Ignore decode error
    }
  }

  // 3. Try to parse tenantSlug from public API paths
  const pathname = req.nextUrl.pathname;
  const match = pathname.match(/^\/api\/public\/([^\/]+)/);
  if (match && match[1] !== 'invoice' && match[1] !== 'check-slug') {
    return `${prefix}:tenant:${match[1]}`;
  }

  // 4. Fallback to IP-based rate limiting
  const ip = req.headers.get('x-forwarded-for') || '127.0.0.1';
  return `${prefix}:ip:${ip}`;
}

// Simple, robust in-memory rate limiter based on sliding/fixed window
export function checkRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  
  // Periodic cleanup to avoid memory leaks
  if (cache.size > 2000) {
    for (const [k, v] of cache.entries()) {
      if (now > v.resetTime) {
        cache.delete(k);
      }
    }
  }

  const record = cache.get(key);

  if (!record) {
    const newRecord: RateLimitRecord = {
      count: 1,
      resetTime: now + windowMs,
    };
    cache.set(key, newRecord);
    return {
      success: true,
      limit,
      remaining: limit - 1,
      reset: newRecord.resetTime,
    };
  }

  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
    return {
      success: true,
      limit,
      remaining: limit - 1,
      reset: record.resetTime,
    };
  }

  if (record.count >= limit) {
    return {
      success: false,
      limit,
      remaining: 0,
      reset: record.resetTime,
    };
  }

  record.count += 1;
  return {
    success: true,
    limit,
    remaining: limit - record.count,
    reset: record.resetTime,
  };
}
