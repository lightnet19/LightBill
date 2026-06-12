import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await params;

    const batch = await prisma.voucherBatch.findUnique({
      where: { id: batchId },
      include: {
        package: true,
        router: true,
        mitra: true,
        vouchers: {
          orderBy: { username: 'asc' },
        },
      },
    });

    if (!batch) {
      return NextResponse.json(
        { success: false, error: 'Batch voucher tidak ditemukan.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      batch,
    });
  } catch (error: any) {
    console.error('Error fetching batch detail:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat detail batch.' },
      { status: 500 }
    );
  }
}
