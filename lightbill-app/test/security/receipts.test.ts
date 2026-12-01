import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// OCR would download Tesseract data or call OCR.space; not under test here.
vi.mock('@/lib/ocr', () => ({ performOcr: vi.fn(async () => ({ text: '', amount: null })) }));
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken, clientToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as verifyUpload from '@/app/api/client/payment/verify/route';
import * as receipts from '@/app/api/finance/receipts/[...key]/route';

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-'));
  process.env.RECEIPT_STORAGE_DIR = dir;
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.RECEIPT_STORAGE_DIR;
});

async function upload(file: File) {
  const inv = await prisma.invoice.create({
    data: { tenantId: FX.tenantId, customerId: FX.customerActive, period: `2032-${Math.random()}`, amount: 100000, totalAmount: 100000, status: 'terbit', dueDate: new Date() },
  });
  const form = new FormData();
  form.set('invoiceId', inv.id);
  form.set('file', file);
  return call(verifyUpload.POST, '/api/client/payment/verify', { method: 'POST', token: await clientToken(), form });
}

describe('SEC-H03 receipt uploads', () => {
  it('rejects non-image content regardless of extension', async () => {
    const html = new File(['<html><script>alert(document.cookie)</script></html>'], 'receipt.jpg', { type: 'image/jpeg' });
    expect((await upload(html)).status).toBe(400);
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], 'r.svg');
    expect((await upload(svg)).status).toBe(400);
  });

  it('rejects files over 5 MB', async () => {
    expect((await upload(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.jpg'))).status).toBe(413);
  });

  it('stores a re-encoded JPEG outside public/ and serves it only to authorised staff', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#0f0' } })
      .png().withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-owner' } } }).toBuffer();
    const r = await upload(new File([new Uint8Array(png)], 'proof.html'));
    expect(r.status).toBe(200);

    const v = await prisma.manualPaymentVerification.findFirst({ orderBy: { createdAt: 'desc' } });
    expect(v?.imageUrl).toMatch(/^\/api\/finance\/receipts\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/);
    const key = v!.imageUrl.replace('/api/finance/receipts/', '').split('/');
    const stored = fs.readFileSync(path.join(dir, ...key));
    expect(stored.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    expect(stored.includes(Buffer.from('secret-gps-owner'))).toBe(false);

    const get = async (role?: 'kasir' | 'teknisi') =>
      call(receipts.GET, v!.imageUrl, { params: { key }, token: role ? await staffToken(role) : undefined });
    expect((await get()).status).toBe(401);
    expect((await get('teknisi')).status).toBe(403);
    const ok = await get('kasir');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/jpeg');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('rejects path traversal keys', async () => {
    const r = await call(receipts.GET, '/api/finance/receipts/x', { params: { key: ['..', '..', 'etc', 'passwd'] }, token: await staffToken('kasir') });
    expect(r.status).toBe(404);
  });
});
