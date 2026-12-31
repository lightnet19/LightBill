import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('tesseract.js', () => ({ default: { recognize: vi.fn(async () => ({ data: { text: 'Total Rp 150.000' } })) } }));

import { performOcr } from '@/lib/ocr';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.OCR_SPACE_API_KEY; });

describe('OCR privacy', () => {
  it('never sends receipts to OCR.space without an ISP-configured key', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const r = await performOcr(Buffer.from('img'), 'IDR', null);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(r.amount).toBe(150000);
  });

  it('uses OCR.space with the tenant key and never the public demo key', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ParsedResults: [{ ParsedText: 'Rp 75.000' }] })));
    vi.stubGlobal('fetch', fetchSpy);
    const r = await performOcr(Buffer.from('img'), 'IDR', 'tenant-key');
    expect(fetchSpy).toHaveBeenCalledOnce();
    const body = String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(body).toContain('apikey=tenant-key');
    expect(body).not.toContain('helloworld');
    expect(r.amount).toBe(75000);
  });

  it('does not take an account number for the amount', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ParsedResults: [{ ParsedText: 'Transfer 1234567890\nRp 150.000' }] }))));
    expect((await performOcr(Buffer.from('img'), 'IDR', 'tenant-key')).amount).toBe(150000);
  });
});
