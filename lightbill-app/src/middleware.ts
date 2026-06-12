import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/jwt';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Match path-based tenant prefix: /t/{slug}
  // This matches paths like /t/my-isp, /t/my-isp/dashboard, /t/my-isp/login, etc.
  const match = pathname.match(/^\/t\/([^\/]+)(\/.*)?$/);
  if (match) {
    const slug = match[1].toLowerCase();
    const subpath = match[2] || '/';

    // Skip static assets, API calls, or files with extensions
    if (slug === 'assets' || slug === 'api' || slug.includes('.')) {
      return NextResponse.next();
    }

    // 1. Handle root /t/{slug} request -> redirect to login
    if (subpath === '/' || subpath === '') {
      return NextResponse.redirect(new URL(`/t/${slug}/login`, request.url));
    }

    // 2. Handle /t/{slug}/login requests
    if (subpath === '/login' || subpath === '/login/') {
      // Just serve the login page normally
      return NextResponse.next();
    }

    // 3. Handle /t/{slug}/dashboard paths -> require token verification
    if (subpath.startsWith('/dashboard')) {
      const token = request.cookies.get('lnb_token')?.value;

      if (!token) {
        // Redirect to login page
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=session_expired`, request.url));
      }

      const decoded = await verifyToken(token);
      if (!decoded) {
        // Invalid or expired token
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=session_invalid`, request.url));
      }

      // Check if user is platform admin (they can view any tenant dashboard if needed, or bypass)
      const isPlatformAdmin = decoded.role === 'super_admin' || decoded.type === 'platform';

      // Check if JWT tenant matches url slug (unless platform admin)
      if (!isPlatformAdmin && decoded.tenantSlug !== slug) {
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=unauthorized_tenant`, request.url));
      }

      const requestHeaders = new Headers(request.headers);
      if (decoded.tenantId) {
        requestHeaders.set('x-tenant-id', decoded.tenantId);
      }
      
      const internalPath = subpath; // this starts with /dashboard
      
      const response = NextResponse.rewrite(
        new URL(internalPath, request.url),
        {
          request: {
            headers: requestHeaders,
          },
        }
      );
      return response;
    }
    
    // 4. Handle /t/{slug}/reseller paths -> require token verification and role === 'reseller'
    if (subpath.startsWith('/reseller')) {
      const token = request.cookies.get('lnb_token')?.value;

      if (!token) {
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=session_expired`, request.url));
      }

      const decoded = await verifyToken(token);
      if (!decoded) {
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=session_invalid`, request.url));
      }

      // Check if JWT tenant matches url slug (unless platform admin)
      const isPlatformAdmin = decoded.role === 'super_admin' || decoded.type === 'platform';
      if (!isPlatformAdmin && decoded.tenantSlug !== slug) {
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=unauthorized_tenant`, request.url));
      }

      // Check if user is reseller
      if (!isPlatformAdmin && decoded.role !== 'reseller') {
        return NextResponse.redirect(new URL(`/t/${slug}/login?error=unauthorized`, request.url));
      }

      const requestHeaders = new Headers(request.headers);
      if (decoded.tenantId) {
        requestHeaders.set('x-tenant-id', decoded.tenantId);
      }
      if (decoded.userId) {
        requestHeaders.set('x-user-id', decoded.userId);
      }
      
      const internalPath = subpath; // this starts with /reseller
      
      const response = NextResponse.rewrite(
        new URL(internalPath, request.url),
        {
          request: {
            headers: requestHeaders,
          },
        }
      );
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/t/:path*'],
};
