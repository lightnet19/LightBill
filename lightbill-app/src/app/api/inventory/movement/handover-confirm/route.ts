import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { deviceId } = body;

  if (!deviceId) {
    return Response.json({ error: 'Device ID is required' }, { status: 400 });
  }

  const device = await prisma.deviceAsset.findFirst({
    where: { id: deviceId, tenantId: user.tenantId },
  });

  if (!device) {
    return Response.json({ error: 'Device not found' }, { status: 404 });
  }

  if (device.status !== 'PENDING_HANDOVER') {
    return Response.json({ error: 'Device is not pending handover confirmation' }, { status: 400 });
  }

  // Allow either the assigned staff member or an inventory manager to confirm
  if (device.staffId !== user.id && !can(user, Action.MANAGE_INVENTORY)) {
    return Response.json({ error: 'Unauthorized to confirm handover for this device' }, { status: 403 });
  }

  const updated = await prisma.deviceAsset.update({
    where: { id: deviceId, tenantId: user.tenantId },
    data: {
      status: 'BORROWED',
    },
  });

  await prisma.inventoryLog.create({
    data: {
      tenantId: user.tenantId,
      assetType: 'DEVICE',
      deviceAssetId: deviceId,
      action: 'BORROWED',
      actorId: user.id,
      description: `Teknisi mengonfirmasi serah-terima perangkat: ${device.brand} ${device.model} (SN: ${device.sn})`,
    },
  });

  return Response.json({ success: true, device: updated });
}
