import { NextRequest } from 'next/server';

interface TenantLike {
  lnbServerUrl?: string | null;
}

/**
 * Mendapatkan base URL dari server LNB dengan 4-layer priority chain:
 * 1. Tenant.lnbServerUrl (Database Config Override)
 * 2. NEXTAUTH_URL (Environment variable)
 * 3. NEXT_PUBLIC_APP_URL (Environment variable)
 * 4. HTTP Headers (x-forwarded-host / host)
 */
export function getServerBaseUrl(
  req?: Request | NextRequest | null,
  tenant?: TenantLike | null
): string {
  // Layer 1: DB Config Override
  if (tenant?.lnbServerUrl) {
    let url = tenant.lnbServerUrl.trim();
    if (url.endsWith('/')) {
      url = url.slice(0, -1);
    }
    return url;
  }

  // Layer 2: NEXTAUTH_URL
  if (process.env.NEXTAUTH_URL) {
    let url = process.env.NEXTAUTH_URL.trim();
    if (url.endsWith('/')) {
      url = url.slice(0, -1);
    }
    return url;
  }

  // Layer 3: NEXT_PUBLIC_APP_URL
  if (process.env.NEXT_PUBLIC_APP_URL) {
    let url = process.env.NEXT_PUBLIC_APP_URL.trim();
    if (url.endsWith('/')) {
      url = url.slice(0, -1);
    }
    return url;
  }

  // Layer 4: HTTP Host Header
  if (req) {
    try {
      const headers = req.headers;
      const host = headers.get('x-forwarded-host') || headers.get('host');
      if (host) {
        const proto = headers.get('x-forwarded-proto') || 'http';
        return `${proto}://${host}`;
      }
    } catch (e) {
      // Ignored
    }
  }

  // Fallback terakhir
  return 'http://localhost:3000';
}
