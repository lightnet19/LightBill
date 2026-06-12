import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json();
  const { deviceIds, staffId, description } = body;

  if (!deviceIds || !Array.isArray(deviceIds) || deviceIds.length === 0 || !staffId) {
    return Response.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const staff = await prisma.staff.findFirst({
    where: { id: staffId, tenantId: user.tenantId },
  });

  if (!staff) {
    return Response.json({ error: 'Staff not found' }, { status: 404 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: { requireAssetHandover: true },
  });

  const requireHandover = tenant?.requireAssetHandover ?? false;
  const targetStatus = requireHandover ? 'PENDING_HANDOVER' : 'BORROWED';

  const updatedDevices = [];
  const errors = [];

  for (const id of deviceIds) {
    const device = await prisma.deviceAsset.findFirst({
      where: { id, tenantId: user.tenantId },
    });

    if (!device) {
      errors.push(`Device ID ${id} not found.`);
      continue;
    }

    if (device.status !== 'AVAILABLE') {
      errors.push(`Device ${device.brand} ${device.model} (SN: ${device.sn}) is not available (Current status: ${device.status}).`);
      continue;
    }

    const updated = await prisma.deviceAsset.update({
      where: { id, tenantId: user.tenantId },
      data: {
        status: targetStatus,
        staffId: staffId,
      },
    });

    await prisma.inventoryLog.create({
      data: {
        tenantId: user.tenantId,
        assetType: 'DEVICE',
        deviceAssetId: device.id,
        action: requireHandover ? 'BORROWED' : 'BORROWED', // log action BORROWED
        actorId: user.id,
        description: description || `Perangkat dipinjamkan ke teknisi ${staff.name} (${requireHandover ? 'Menunggu Konfirmasi' : 'Serah Terima Langsung'})`,
      },
    });

    updatedDevices.push(updated);
  }

  return Response.json({ success: true, count: updatedDevices.length, updated: updatedDevices, errors });
}
