import { describe, it, expect } from 'vitest';
import { buildPaymentInstructions } from '@/lib/payment/instructions';
import { securityHeaders, apiHeaders, pageCsp, createNonce, cspHeaderName } from '@/lib/security-headers';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

describe('P5-5 payment instructions are data, not HTML', () => {
  it('keeps gateway-supplied VA numbers as plain text segments', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const r = buildPaymentInstructions('BCA_VA', 'tripay', evil, 150000);
    expect(r.paymentName).toBe('BCA Virtual Account');
    const segs = r.steps.flat();
    expect(segs).toContainEqual({ text: evil, strong: true });
    expect(segs.some((s) => s.text.includes('Rp 150.000'))).toBe(true);
  });

  it('covers QRIS and simulator channels and returns no steps for unknown channels', () => {
    expect(buildPaymentInstructions('QRIS', 'tripay', '', 1).paymentName).toBe('QRIS Instan');
    expect(buildPaymentInstructions('simulator_va', 'simulator', '', 1).intro).toMatch(/simulasi/);
    expect(buildPaymentInstructions('ALFAMART', 'tripay', '', 1).steps).toEqual([]);
  });
});

describe('security headers', () => {
  const get = (name: string) => securityHeaders().find((h) => h.key === name)?.value;

  it('sends anti-clickjacking and sniffing headers on every response', () => {
    expect(get('X-Frame-Options')).toBe('DENY');
    expect(get('X-Content-Type-Options')).toBe('nosniff');
    expect(get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(apiHeaders()[0].value).toContain("default-src 'none'");
  });

  it('page CSP is nonce-based: no unsafe-inline or host allow-list for scripts', () => {
    const csp = pageCsp('abc123');
    const script = csp.split('; ').find((d) => d.startsWith('script-src'))!;
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain('unpkg');
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toContain('qrserver');
  });

  it('nonces are random and base64', () => {
    const a = createNonce(); const b = createNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it('the proxy enforces a fresh nonce policy on page requests', async () => {
    const res = await proxy(new NextRequest('http://test.local/login'));
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    const again = (await proxy(new NextRequest('http://test.local/login'))).headers.get('content-security-policy');
    expect(again).not.toBe(csp);
  });

  it('CSP_REPORT_ONLY switches the page policy to report-only', () => {
    process.env.CSP_REPORT_ONLY = 'true';
    try { expect(cspHeaderName()).toBe('Content-Security-Policy-Report-Only'); } finally { delete process.env.CSP_REPORT_ONLY; }
    expect(cspHeaderName()).toBe('Content-Security-Policy');
  });
});
