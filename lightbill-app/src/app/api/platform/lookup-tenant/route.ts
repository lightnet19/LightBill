import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const rateLimitKey = getRateLimitKey(req, 'public_lookup_tenant');
    const rateLimitResult = checkRateLimit(rateLimitKey, 30, 60000);
    if (!rateLimitResult.success) {
      return NextResponse.json({ success: false, error: 'Terlalu banyak permintaan. Coba lagi nanti.' }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');
    if (!slug) {
      return NextResponse.json({ error: 'Slug wajib diisi.' }, { status: 400 });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { slug: slug.toLowerCase() },
      select: {
        id: true,
        name: true,
        slug: true,
        isActive: true,
        brandColor: true,
        faviconUrl: true
      }
    });

    if (!tenant) {
      return NextResponse.json({ success: false, error: 'Tenant ISP tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, tenant });
  } catch (error: any) {
    console.error('[Lookup Tenant API Error]', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
