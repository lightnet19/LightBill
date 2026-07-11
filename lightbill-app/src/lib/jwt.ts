import { SignJWT, jwtVerify } from 'jose';

function assertJwtSecret() {
  if (process.env.NODE_ENV === 'production' && !process.env.NEXTAUTH_SECRET && !process.env.JWT_SECRET) {
    throw new Error(
      '[Light.Bill FATAL] NEXTAUTH_SECRET atau JWT_SECRET tidak di-set!\n' +
      'Set NEXTAUTH_SECRET di environment variables hosting Anda.\n' +
      'Generate dengan run command: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"'
    );
  }
}

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET || 'lightbill-super-secret-key-at-least-32-characters-long'
);

export async function signToken(payload: any, expiry = '1h'): Promise<string> {
  assertJwtSecret();
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(JWT_SECRET);
}

export async function verifyToken(token: string): Promise<any | null> {
  assertJwtSecret();
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return payload;
  } catch (err) {
    return null;
  }
}
