import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireReseller } from '@/lib/auth';
import { serverError } from '@/lib/http';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await params;
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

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
        router: { select: { id: true, name: true } },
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
  } catch (error) {
    console.error('[Reseller Batch Details GET Error]', error);
    return serverError(error, 'api/reseller/vouchers/[batchId]', 'Gagal memuat detail voucher batch.');
  }
}
