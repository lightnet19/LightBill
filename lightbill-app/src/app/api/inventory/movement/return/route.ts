import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { deviceId, targetStatus, description } = body;

  if (!deviceId || !targetStatus) {
    return Response.json({ error: 'ID perangkat dan status tujuan wajib diisi.' }, { status: 400 });
  }

  if (targetStatus !== 'AVAILABLE' && targetStatus !== 'DAMAGED' && targetStatus !== 'IN_REPAIR') {
    return Response.json({ error: 'Status tujuan tidak dikenal.' }, { status: 400 });
  }

  const device = await prisma.deviceAsset.findFirst({
    where: { id: deviceId, tenantId: user.tenantId },
    include: {
      customer: { select: { name: true } },
      staff: { select: { name: true } },
    },
  });

  if (!device) {
    return Response.json({ error: 'Perangkat tidak ditemukan.' }, { status: 404 });
  }

  // Technicians may only return devices assigned to them.
  if (device.staffId !== user.id && !can(user, Action.MANAGE_INVENTORY)) {
    return Response.json({ error: 'Perangkat ini tidak ditugaskan kepada Anda.' }, { status: 403 });
  }

  const currentOwner = device.customer?.name 
    ? `pelanggan ${device.customer.name}` 
    : (device.staff?.name ? `teknisi ${device.staff.name}` : 'Gudang');

  const { status, staffId, customerId } = device;
  if (status === targetStatus && !staffId && !customerId) {
    return Response.json({ error: 'Perangkat sudah berada di gudang.' }, { status: 409 });
  }
  // As it was read: it may have been returned or installed elsewhere meanwhile.
  const returned = await prisma.deviceAsset.updateMany({
    where: { id: deviceId, tenantId: user.tenantId, status, staffId, customerId },
    data: {
      status: targetStatus,
      customerId: null,
      staffId: null, // Return to warehouse means no longer assigned
    },
  });
  if (returned.count === 0) {
    return Response.json({ error: 'Status perangkat baru saja berubah. Muat ulang halaman.' }, { status: 409 });
  }
  const updated = await prisma.deviceAsset.findUniqueOrThrow({ where: { id: deviceId } });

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
