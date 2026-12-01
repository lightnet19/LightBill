import { describe, it, expect } from 'vitest';
import { buildPaymentInstructions } from '@/lib/payment/instructions';
import { securityHeaders, fullCsp } from '@/lib/security-headers';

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

describe('P5-5 security headers', () => {
  const get = (name: string) => securityHeaders().find((h) => h.key === name)?.value;

  it('enforces anti-clickjacking and injection-limiting directives', () => {
    const csp = get('Content-Security-Policy')!;
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(get('X-Frame-Options')).toBe('DENY');
    expect(get('X-Content-Type-Options')).toBe('nosniff');
    expect(get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('ships the full policy as report-only unless CSP_ENFORCE=true', () => {
    expect(get('Content-Security-Policy-Report-Only')).toBe(fullCsp());
    process.env.CSP_ENFORCE = 'true';
    try {
      expect(get('Content-Security-Policy')).toBe(fullCsp());
      expect(get('Content-Security-Policy-Report-Only')).toBeUndefined();
    } finally {
      delete process.env.CSP_ENFORCE;
    }
  });

  it('does not allow third-party QR services', () => {
    expect(fullCsp()).not.toContain('qrserver');
  });
});
