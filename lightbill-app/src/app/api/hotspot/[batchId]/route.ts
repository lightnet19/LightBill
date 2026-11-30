import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  const guard = await requireStaff(request, Action.MANAGE_HOTSPOT);
  if (!guard.ok) return guard.response;

  try {
    const { batchId } = await params;

    const batch = await prisma.voucherBatch.findFirst({
      where: { id: batchId, tenantId: guard.user.tenantId },
      include: {
        package: true,
        router: { select: { id: true, name: true } },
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
