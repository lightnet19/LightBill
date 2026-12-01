import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { approveRegistration } from '@/lib/field-registration-service';
import { serverError } from '@/lib/http';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.APPROVE_REGISTRATION);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  // Only Admin can approve registrations manually

  const { id } = await params;

  try {
    const result = await approveRegistration(id, user.id, user.tenantId);

    return Response.json({
      success: true,
      message: `Pendaftaran untuk pelanggan "${result.customer.name}" telah disetujui dan diaktifkan.`,
      customer: result.customer,
      registration: result.registration,
      invoice: result.invoice,
    });
  } catch (error: any) {
    console.error('[Manual Approve Error]', error);
    return serverError(error, 'api/field-registration/[id]/approve', 'Gagal memproses persetujuan registrasi.');
  }
}
