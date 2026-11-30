import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/jwt';

/**
 * Page access guard for the staff dashboard and reseller portal.
 * API routes enforce their own authorization (src/lib/route-policy.ts).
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

    // Role check for reseller
    if (isReseller && decoded.role !== 'reseller') {
      return NextResponse.redirect(new URL('/login?error=unauthorized', request.url));
    }

    // Role check for dashboard
    if (isDashboard && decoded.role === 'reseller') {
      return NextResponse.redirect(new URL('/reseller', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/reseller/:path*'],
};
