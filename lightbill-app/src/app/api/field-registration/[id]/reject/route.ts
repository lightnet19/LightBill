import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  // Only Admin can reject registrations manually
  if (user.role !== 'admin') {
    return Response.json(
      { error: 'Hanya Admin yang dapat menolak pendaftaran pelanggan baru.' },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    const { reason } = await req.json();
    if (!reason) {
      return Response.json(
        { error: 'Alasan penolakan wajib diisi.' },
        { status: 400 }
      );
    }

    const reg = await prisma.customerRegistration.findFirst({
      where: { id, tenantId: user.tenantId, status: 'pending' }
    });

    if (!reg) {
      return Response.json(
        { error: 'Registrasi tidak ditemukan atau sudah diproses sebelumnya.' },
        { status: 404 }
      );
    }

    const updatedReg = await prisma.customerRegistration.update({
      where: { id },
      data: {
        status: 'rejected',
        reviewedBy: user.id,
        reviewedAt: new Date(),
        rejectionReason: reason
      }
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'field_reg_rejected',
        detail: `Menolak pendaftaran pelanggan ${reg.nameKtp} (PPPoE: ${reg.pppoeUser}). Alasan: ${reason}`
      }
    });

    return Response.json({
      success: true,
      message: `Pendaftaran untuk pelanggan "${reg.nameKtp}" telah ditolak.`,
      registration: updatedReg
    });
  } catch (error: any) {
    console.error('[Manual Reject Error]', error);
    return Response.json({
      success: false,
      error: error.message || 'Gagal memproses penolakan registrasi.',
    }, { status: 500 });
  }
}
