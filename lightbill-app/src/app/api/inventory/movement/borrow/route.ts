import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { deviceIds, staffId, description } = body;

  if (!deviceIds || !Array.isArray(deviceIds) || deviceIds.length === 0 || !staffId) {
    return Response.json({ error: 'Data wajib belum lengkap.' }, { status: 400 });
  }

  const staff = await prisma.staff.findFirst({
    where: { id: staffId, tenantId: user.tenantId },
  });

  if (!staff) {
    return Response.json({ error: 'Karyawan tidak ditemukan.' }, { status: 404 });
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
      errors.push(`Perangkat dengan ID ${id} tidak ditemukan.`);
      continue;
    }

    if (device.status !== 'AVAILABLE') {
      errors.push(`Perangkat ${device.brand} ${device.model} (SN: ${device.sn}) tidak tersedia (status: ${device.status}).`);
      continue;
    }

    const taken = await prisma.deviceAsset.updateMany({
      where: { id, tenantId: user.tenantId, status: 'AVAILABLE' },
      data: { status: targetStatus, staffId },
    });
    if (taken.count === 0) {
      errors.push(`Perangkat ${device.brand} ${device.model} (SN: ${device.sn}) baru saja diambil orang lain.`);
      continue;
    }
    const updated = await prisma.deviceAsset.findUniqueOrThrow({ where: { id } });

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
