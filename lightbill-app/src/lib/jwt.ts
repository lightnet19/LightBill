import { SignJWT, jwtVerify } from 'jose';

// Development-only fallback; production refuses to run without a secret
// (see lib/env.ts, validated at startup, and the check below).
const DEV_FALLBACK_SECRET = 'lightbill-dev-only-jwt-secret-not-for-production';

function jwtKey(): Uint8Array {
  const secret = process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[Light.Bill FATAL] NEXTAUTH_SECRET atau JWT_SECRET tidak di-set.');
    }
    return new TextEncoder().encode(DEV_FALLBACK_SECRET);
  }
  return new TextEncoder().encode(secret);
}

export async function signToken(payload: Record<string, unknown>, expiry = '1h'): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(jwtKey());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers read typed fields from the payload
export async function verifyToken(token: string): Promise<any | null> {
  try {
    const { payload } = await jwtVerify(token, jwtKey(), { algorithms: ['HS256'] });
    return payload;
  } catch {
    return null;
  }
}
