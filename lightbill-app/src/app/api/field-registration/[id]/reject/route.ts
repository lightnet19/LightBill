import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.APPROVE_REGISTRATION);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  // Only Admin can reject registrations manually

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

    // Only a still pending one: an approval may have landed since it was read.
    const rejected = await prisma.customerRegistration.updateMany({
      where: { id, tenantId: user.tenantId, status: 'pending' },
      data: {
        status: 'rejected',
        reviewedBy: user.id,
        reviewedAt: new Date(),
        rejectionReason: reason
      }
    });
    if (rejected.count === 0) {
      return Response.json(
        { error: 'Registrasi tidak ditemukan atau sudah diproses sebelumnya.' },
        { status: 404 }
      );
    }
    const updatedReg = await prisma.customerRegistration.findUniqueOrThrow({ where: { id } });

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
  } catch (error) {
    console.error('[Manual Reject Error]', error);
    return serverError(error, 'api/field-registration/[id]/reject', 'Gagal memproses penolakan registrasi.');
  }
}
