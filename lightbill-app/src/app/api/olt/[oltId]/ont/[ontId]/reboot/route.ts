import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { serverError } from '@/lib/http';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId, ontId } = await params;

  const ont = await prisma.ontDevice.findFirst({
    where: {
      id: ontId,
      oltId,
      olt: { tenantId: user.tenantId },
    },
    include: {
      olt: true,
    },
  });

  if (!ont) {
    return Response.json({ error: 'ONT tidak ditemukan.' }, { status: 404 });
  }

  const client = getOltClient(ont.olt);
  try {
    await client.connect();
    await client.rebootOnt(ont.ponPort, ont.onuId || 0);
    await client.disconnect();

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'ont_reboot',
        detail: `Reboot ONT ${ont.sn} via OLT ${ont.olt.name} (${ont.ponPort}:${ont.onuId})`,
      },
    });

    return Response.json({ success: true, message: 'Sinyal reboot ONT berhasil dikirim.' });
  } catch (error) {
    try {
      await client.disconnect();
    } catch {}
    return serverError(error, 'api/olt/[oltId]/ont/[ontId]/reboot', 'Gagal mengirim sinyal reboot ke ONT');
  }
}
