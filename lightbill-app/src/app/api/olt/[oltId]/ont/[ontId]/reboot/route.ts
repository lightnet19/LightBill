import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getOltClient } from '@/lib/olt/OltClientFactory';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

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
    return Response.json({ error: 'ONT not found' }, { status: 404 });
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

    return Response.json({ success: true, message: 'ONT reboot signal sent successfully' });
  } catch (error: any) {
    try {
      await client.disconnect();
    } catch {}
    return Response.json({
      error: error.message || 'Gagal mengirim sinyal reboot ke ONT',
    }, { status: 500 });
  }
}
