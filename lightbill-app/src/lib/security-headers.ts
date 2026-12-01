/**
 * HTTP security headers.
 *
 * Pages get a strict Content-Security-Policy with a fresh nonce per request
 * from src/proxy.ts (`pageCsp`). Next.js reads the nonce from the request's
 * CSP header and attaches it to its own scripts, so `script-src` needs no
 * 'unsafe-inline'; 'strict-dynamic' lets those trusted scripts load further
 * scripts (e.g. Midtrans Snap) without allow-listing script hosts.
 *
 * Everything else (API responses, static files) gets the static headers from
 * next.config.ts (`securityHeaders`), including a minimal CSP.
 *
 * Inline `style` attributes are used throughout the UI, so `style-src` keeps
 * 'unsafe-inline'; style injection cannot run script.
 *
 * Set CSP_REPORT_ONLY=true to send the page policy as
 * Content-Security-Policy-Report-Only while diagnosing a violation.
 */
const isProd = process.env.NODE_ENV === 'production';

/** Directives that apply to every response, pages and APIs alike. */
export const BASE_CSP = [
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const MIDTRANS = 'https://app.midtrans.com https://app.sandbox.midtrans.com https://api.midtrans.com https://api.sandbox.midtrans.com';

/** Full policy for HTML pages. */
export function pageCsp(nonce: string): string {
  const dev = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Map tiles, a chat background image and gateway logos.
    "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://user-images.githubusercontent.com https://*.midtrans.com",
    `connect-src 'self' ${MIDTRANS}${dev ? ' ws: wss:' : ''}`,
    `frame-src 'self' ${MIDTRANS}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    BASE_CSP,
  ].join('; ');
}

export function cspHeaderName(): string {
  return process.env.CSP_REPORT_ONLY === 'true' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
}

/** A fresh, unguessable nonce (Edge and Node runtimes). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Static headers for every response (next.config.ts). */
export function securityHeaders(): { key: string; value: string }[] {
  const headers = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  ];
  // Browsers ignore HSTS over plain HTTP, so it is harmless on local installs.
  if (isProd) headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
  return headers;
}

/** Minimal CSP for non-page responses (API JSON, files). Pages get pageCsp from the proxy. */
export function apiHeaders(): { key: string; value: string }[] {
  return [{ key: 'Content-Security-Policy', value: `default-src 'none'; ${BASE_CSP}` }];
}
