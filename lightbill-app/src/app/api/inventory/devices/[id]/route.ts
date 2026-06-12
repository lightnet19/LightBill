import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const body = await req.json();
  const { category, brand, model, sn, macAddress, status, supplier, purchaseDate, warrantyExpiry, notes } = body;

  const existingDevice = await prisma.deviceAsset.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!existingDevice) {
    return Response.json({ error: 'Device not found' }, { status: 404 });
  }

  if (sn && sn.trim() !== existingDevice.sn) {
    const snConflict = await prisma.deviceAsset.findFirst({
      where: { tenantId: user.tenantId, sn: sn.trim(), NOT: { id } },
    });
    if (snConflict) {
      return Response.json({ error: `Serial Number ${sn.trim()} already exists` }, { status: 400 });
    }
  }

  const updated = await prisma.deviceAsset.update({
    where: { id, tenantId: user.tenantId },
    data: {
      category: category ?? existingDevice.category,
      brand: brand ?? existingDevice.brand,
      model: model ?? existingDevice.model,
      sn: sn ? sn.trim() : existingDevice.sn,
      macAddress: macAddress !== undefined ? (macAddress ? macAddress.trim() : null) : existingDevice.macAddress,
      status: status ?? existingDevice.status,
      supplier: supplier !== undefined ? supplier : existingDevice.supplier,
      purchaseDate: purchaseDate ? new Date(purchaseDate) : existingDevice.purchaseDate,
      warrantyExpiry: warrantyExpiry !== undefined ? (warrantyExpiry ? new Date(warrantyExpiry) : null) : existingDevice.warrantyExpiry,
      notes: notes !== undefined ? notes : existingDevice.notes,
    },
  });

  if (status && status !== existingDevice.status) {
    await prisma.inventoryLog.create({
      data: {
        tenantId: user.tenantId,
        assetType: 'DEVICE',
        deviceAssetId: id,
        action: status,
        actorId: user.id,
        description: `Status perangkat diubah dari ${existingDevice.status} menjadi ${status}`,
      },
    });
  }

  return Response.json(updated);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const existingDevice = await prisma.deviceAsset.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!existingDevice) {
    return Response.json({ error: 'Device not found' }, { status: 404 });
  }

  await prisma.deviceAsset.delete({
    where: { id, tenantId: user.tenantId },
  });

  await prisma.inventoryLog.create({
    data: {
      tenantId: user.tenantId,
      assetType: 'DEVICE',
      action: 'RETIRED',
      actorId: user.id,
      description: `Perangkat dihapus dari sistem: ${existingDevice.brand} ${existingDevice.model} (SN: ${existingDevice.sn})`,
    },
  });

  return Response.json({ success: true });
}
