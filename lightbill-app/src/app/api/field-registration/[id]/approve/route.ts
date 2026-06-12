import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { approveRegistration } from '@/lib/field-registration-service';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  // Only Admin can approve registrations manually
  if (user.role !== 'admin') {
    return Response.json(
      { error: 'Hanya Admin yang dapat menyetujui pendaftaran pelanggan baru.' },
      { status: 403 }
    );
  }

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
    return Response.json({
      success: false,
      error: error.message || 'Gagal memproses persetujuan registrasi.',
    }, { status: 500 });
  }
}
