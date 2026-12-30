import { NextRequest } from 'next/server';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { approveRegistration, RegistrationError } from '@/lib/field-registration-service';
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
      message: result.routerProvisioned
        ? `Pendaftaran untuk pelanggan "${result.customer.name}" telah disetujui dan diaktifkan.`
        : `Pendaftaran "${result.customer.name}" disetujui, tetapi akun PPPoE belum dibuat di router (${result.routerError}). Jalankan Sinkronisasi Router, lalu kirim info akun ke pelanggan.`,
      routerProvisioned: result.routerProvisioned,
      routerError: result.routerError,
      customer: result.customer,
      registration: result.registration,
      invoice: result.invoice,
      activationText: result.activationText,
    });
  } catch (error) {
    if (error instanceof RegistrationError) {
      return Response.json({ success: false, error: error.message }, { status: 409 });
    }
    console.error('[Manual Approve Error]', error);
    return serverError(error, 'api/field-registration/[id]/approve', 'Gagal memproses persetujuan registrasi.');
  }
}
