import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await params;
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Data Mitra tidak ditemukan.' }, { status: 404 });
    }

    const batch = await prisma.voucherBatch.findUnique({
      where: { id: batchId },
      include: {
        package: true,
        router: true,
        vouchers: {
          orderBy: { username: 'asc' }
        }
      }
    });

    if (!batch) {
      return NextResponse.json({ success: false, error: 'Batch tidak ditemukan.' }, { status: 404 });
    }

    if (batch.mitraId !== mitra.id) {
      return NextResponse.json({ success: false, error: 'Akses ditolak. Batch ini milik mitra lain.' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      batch
    });
  } catch (error: any) {
    console.error('[Reseller Batch Details GET Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat detail voucher batch.' },
      { status: 500 }
    );
  }
}
