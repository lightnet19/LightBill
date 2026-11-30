import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/jwt';

export async function middleware(request: NextRequest) {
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

    const requestHeaders = new Headers(request.headers);
    if (decoded.tenantId) {
      requestHeaders.set('x-tenant-id', decoded.tenantId);
    }
    if (decoded.id) {
      requestHeaders.set('x-user-id', decoded.id);
    }

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/reseller/:path*'],
};
