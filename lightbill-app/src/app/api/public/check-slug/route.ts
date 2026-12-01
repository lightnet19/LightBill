import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const limited = await limitByIp(req, 'public_check_slug', 30, 60000);
    if (limited) return limited;

    const { searchParams } = new URL(req.url);
    const slug = searchParams.get('slug');

    if (!slug) {
      return NextResponse.json({ available: false, error: 'Slug tidak boleh kosong' });
    }

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '').trim();
    if (cleanSlug.length < 3) {
      return NextResponse.json({ available: false, error: 'Minimal 3 karakter' });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { slug: cleanSlug }
    });

    return NextResponse.json({
      success: true,
      available: !tenant,
      slug: cleanSlug
    });
  } catch (error) {
    return NextResponse.json({ available: false, error: 'Error checking slug' });
  }
}
