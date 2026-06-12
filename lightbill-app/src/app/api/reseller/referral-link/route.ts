import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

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
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Mitra tidak ditemukan.' }, { status: 404 });
    }

    const body = await request.json();
    const { slug } = body;

    if (!slug) {
      return NextResponse.json({ success: false, error: 'Slug tidak boleh kosong.' }, { status: 400 });
    }

    // Clean and validate slug
    const cleanedSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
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
    await prisma.mitra.update({
      where: { id: mitra.id },
      data: { slug: cleanedSlug }
    });

    return NextResponse.json({
      success: true,
      message: 'Referral slug berhasil diperbarui.',
      slug: cleanedSlug
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
