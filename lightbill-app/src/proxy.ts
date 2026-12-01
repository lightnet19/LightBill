import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import { createNonce, cspHeaderName, pageCsp } from '@/lib/security-headers';

/**
 * Runs before every page request:
 *  1. Access guard for the staff dashboard and reseller portal (API routes
 *     enforce their own authorization, see src/lib/route-policy.ts).
 *  2. A per-request CSP nonce. Next.js reads it from the request's
 *     Content-Security-Policy header and applies it to its scripts.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isDashboard = pathname.startsWith('/dashboard');
  const isReseller = pathname.startsWith('/reseller');

  if (isDashboard || isReseller) {
    const token = request.cookies.get('lnb_token')?.value;

    if (!token) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    const decoded = await verifyToken(token);
    if (!decoded || decoded.type !== 'staff') {
      return NextResponse.redirect(new URL('/login?error=session_invalid', request.url));
    }

    if (isReseller && decoded.role !== 'reseller') {
      return NextResponse.redirect(new URL('/login?error=unauthorized', request.url));
    }

    if (isDashboard && decoded.role === 'reseller') {
      return NextResponse.redirect(new URL('/reseller', request.url));
    }

    // The ISP requires 2FA and this account has not set it up yet.
    if (decoded.mfaSetup === true && pathname !== '/dashboard/security') {
      return NextResponse.redirect(new URL('/dashboard/security', request.url));
    }
  }

  const nonce = createNonce();
  const csp = pageCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(cspHeaderName(), csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Every page; not API routes, static files or images.
      source: '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt|xml)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
