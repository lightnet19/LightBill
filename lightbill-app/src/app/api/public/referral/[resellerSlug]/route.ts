import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { localeOf } from '@/lib/tenant-zone';
import { serverError } from '@/lib/http';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ resellerSlug: string }> }
) {
  try {
    const { resellerSlug } = await params;
    if (!resellerSlug) {
      return NextResponse.json({ success: false, error: 'Slug referral tidak valid.' }, { status: 400 });
    }

    // Find the Mitra by slug (case-insensitive lookup)
    const CleanSlug = resellerSlug.trim().toLowerCase();
    const mitra = await prisma.mitra.findFirst({
      where: {
        slug: CleanSlug
      },
      include: {
        tenant: {
          select: {
            name: true,
            slug: true,
            logo: true,
            timezone: true, country: true, currency: true, language: true
          }
        }
      }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Referral link ini tidak valid atau telah dinonaktifkan.' }, { status: 404 });
    }

    if (!mitra.tenant) {
      return NextResponse.json({ success: false, error: 'ISP Partner tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      ...localeOf(mitra.tenant),
      resellerName: mitra.name,
      tenantName: mitra.tenant.name,
      tenantSlug: mitra.tenant.slug,
      brandColor: '#3b82f6',
      logo: mitra.tenant.logo || null
    });
  } catch (error) {
    console.error('[Public Referral API GET Error]', error);
    return serverError(error, 'api/public/referral/[resellerSlug]', 'Gagal memproses link referral.');
  }
}
