/**
 * HTTP security headers applied to every response (next.config.ts).
 *
 * The Content-Security-Policy is split in two:
 *   - Enforced: directives that cannot break legitimate pages but close
 *     whole attack classes (clickjacking, <base> hijacking, plugin content,
 *     forms posting credentials to another origin).
 *   - Report-only: the full resource allow-list. Next.js emits inline
 *     bootstrap scripts, so a strict script-src needs per-request nonces;
 *     until that is in place the full policy runs in report-only mode so
 *     violations are visible in the browser console without breaking the
 *     payment flows (Midtrans Snap) or the network map (Leaflet).
 *     Set CSP_ENFORCE=true to enforce it once the console is clean.
 */
const isProd = process.env.NODE_ENV === 'production';

const ENFORCED_CSP = [
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const MIDTRANS = 'https://app.midtrans.com https://app.sandbox.midtrans.com https://api.midtrans.com https://api.sandbox.midtrans.com';

export function fullCsp(): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''} ${MIDTRANS} https://unpkg.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://unpkg.com https://user-images.githubusercontent.com https://*.midtrans.com",
    `connect-src 'self' ${MIDTRANS}`,
    `frame-src 'self' ${MIDTRANS}`,
    "worker-src 'self' blob:",
    ENFORCED_CSP,
  ].join('; ');
}

export function securityHeaders(): { key: string; value: string }[] {
  const enforceAll = process.env.CSP_ENFORCE === 'true';
  const headers = [
    { key: 'Content-Security-Policy', value: enforceAll ? fullCsp() : ENFORCED_CSP },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  ];
  if (!enforceAll) headers.push({ key: 'Content-Security-Policy-Report-Only', value: fullCsp() });
  // Browsers ignore HSTS over plain HTTP, so it is harmless on local installs.
  if (isProd) headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
  return headers;
}
