import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const body = await req.json();
  const { deviceId, targetStatus, description } = body;

  if (!deviceId || !targetStatus) {
    return Response.json({ error: 'Device ID and Target Status are required' }, { status: 400 });
  }

  if (targetStatus !== 'AVAILABLE' && targetStatus !== 'DAMAGED' && targetStatus !== 'IN_REPAIR') {
    return Response.json({ error: 'Invalid Target Status' }, { status: 400 });
  }

  const device = await prisma.deviceAsset.findFirst({
    where: { id: deviceId, tenantId: user.tenantId },
    include: {
      customer: { select: { name: true } },
      staff: { select: { name: true } },
    },
  });

  if (!device) {
    return Response.json({ error: 'Device not found' }, { status: 404 });
  }

  const currentStatus = device.status;
  const currentOwner = device.customer?.name 
    ? `pelanggan ${device.customer.name}` 
    : (device.staff?.name ? `teknisi ${device.staff.name}` : 'Gudang');

  const updated = await prisma.deviceAsset.update({
    where: { id: deviceId, tenantId: user.tenantId },
    data: {
      status: targetStatus,
      customerId: null,
      staffId: null, // Return to warehouse means no longer assigned
    },
  });

  const actionLog = targetStatus === 'AVAILABLE' ? 'RETURNED' : targetStatus;

  await prisma.inventoryLog.create({
    data: {
      tenantId: user.tenantId,
      assetType: 'DEVICE',
      deviceAssetId: deviceId,
      action: actionLog,
      actorId: user.id,
      description: description || `Pengembalian perangkat dari ${currentOwner} ke Gudang dengan status: ${targetStatus} (SN: ${device.sn})`,
    },
  });

  return Response.json({ success: true, device: updated });
}
