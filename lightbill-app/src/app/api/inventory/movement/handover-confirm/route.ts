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
    return Response.json({ error: 'ID perangkat wajib diisi.' }, { status: 400 });
  }

  const device = await prisma.deviceAsset.findFirst({
    where: { id: deviceId, tenantId: user.tenantId },
  });

  if (!device) {
    return Response.json({ error: 'Perangkat tidak ditemukan.' }, { status: 404 });
  }

  if (device.status !== 'PENDING_HANDOVER') {
    return Response.json({ error: 'Perangkat ini tidak sedang menunggu konfirmasi serah terima.' }, { status: 400 });
  }

  // Allow either the assigned staff member or an inventory manager to confirm
  if (device.staffId !== user.id && !can(user, Action.MANAGE_INVENTORY)) {
    return Response.json({ error: 'Anda tidak berwenang mengonfirmasi serah terima perangkat ini.' }, { status: 403 });
  }

  const confirmed = await prisma.deviceAsset.updateMany({
    where: { id: deviceId, tenantId: user.tenantId, status: 'PENDING_HANDOVER', staffId: device.staffId },
    data: { status: 'BORROWED' },
  });
  if (confirmed.count === 0) {
    return Response.json({ error: 'Status perangkat baru saja berubah. Muat ulang halaman.' }, { status: 409 });
  }
  const updated = await prisma.deviceAsset.findUniqueOrThrow({ where: { id: deviceId } });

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
