import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireReseller } from '@/lib/auth';
import { slugVariants } from '@/lib/referral-service';
import { serverError } from '@/lib/http';

export async function GET(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Mitra tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      slug: mitra.slug,
      commissionRate: mitra.commissionRate
    });
  } catch (error) {
    return serverError(error, 'api/reseller/referral-link');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Mitra tidak ditemukan.' }, { status: 404 });
    }

    const body = await request.json();
    const { slug } = body;

    if (typeof slug !== 'string' || !slug.trim()) {
      return NextResponse.json({ success: false, error: 'Slug tidak boleh kosong.' }, { status: 400 });
    }

    // Clean and validate slug
    const cleanedSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (cleanedSlug.length < 3) {
      return NextResponse.json({ success: false, error: 'Slug minimal harus 3 karakter alfanumerik.' }, { status: 400 });
    }

    // Check if slug is already taken
    const existingMitra = await prisma.mitra.findFirst({
      where: {
        slug: cleanedSlug,
        id: { not: mitra.id }
      }
    });

    if (existingMitra) {
      return NextResponse.json({ success: false, error: 'Referral slug sudah digunakan oleh mitra lain. Silakan pilih slug lain.' }, { status: 400 });
    }

    // Update slug
    // Customers who signed up with the old link stay this partner's: their
    // commission is found by the code on the registration.
    await prisma.$transaction(async (tx) => {
      await tx.mitra.update({ where: { id: mitra.id }, data: { slug: cleanedSlug } });
      if (mitra.slug && mitra.slug !== cleanedSlug) {
        await tx.customerRegistration.updateMany({
          where: { tenantId: mitra.tenantId, referralCode: { in: slugVariants(mitra.slug) } },
          data: { referralCode: cleanedSlug.toUpperCase() },
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Referral slug berhasil diperbarui.',
      slug: cleanedSlug
    });
  } catch (error) {
    return serverError(error, 'api/reseller/referral-link');
  }
}
