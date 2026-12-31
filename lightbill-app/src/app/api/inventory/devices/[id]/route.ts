import { parseDay } from '@/lib/time';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { id } = await params;
  const body = await req.json();
  const { category, brand, model, sn, macAddress, status, supplier, purchaseDate, warrantyExpiry, notes } = body;

  if (status !== undefined && !DEVICE_STATUSES.includes(status)) {
    return Response.json({ error: 'Status perangkat tidak dikenal.' }, { status: 400 });
  }
  if (sn !== undefined && typeof sn !== 'string') {
    return Response.json({ error: 'Serial Number tidak valid.' }, { status: 400 });
  }
  for (const d of [purchaseDate, warrantyExpiry]) {
    if (d && Number.isNaN(new Date(d).getTime())) {
      return Response.json({ error: 'Tanggal tidak valid.' }, { status: 400 });
    }
  }

  const existingDevice = await prisma.deviceAsset.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!existingDevice) {
    return Response.json({ error: 'Perangkat tidak ditemukan.' }, { status: 404 });
  }

  if ([purchaseDate, warrantyExpiry].some((d) => d && !parseDay(d, user.timezone))) {
    return Response.json({ error: 'Tanggal tidak valid.' }, { status: 400 });
  }

  if (sn && sn.trim() !== existingDevice.sn) {
    const snConflict = await prisma.deviceAsset.findFirst({
      where: { tenantId: user.tenantId, sn: sn.trim(), NOT: { id } },
    });
    if (snConflict) {
      return Response.json({ error: `Serial Number ${sn.trim()} sudah terdaftar.` }, { status: 400 });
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
      // In the warehouse nobody holds it.
      ...(status === 'AVAILABLE' ? { customerId: null, staffId: null } : {}),
      supplier: supplier !== undefined ? supplier : existingDevice.supplier,
      purchaseDate: purchaseDate !== undefined ? (purchaseDate ? parseDay(purchaseDate, user.timezone) : null) : existingDevice.purchaseDate,
      warrantyExpiry: warrantyExpiry !== undefined ? (warrantyExpiry ? parseDay(warrantyExpiry, user.timezone) : null) : existingDevice.warrantyExpiry,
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
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { id } = await params;
  const existingDevice = await prisma.deviceAsset.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!existingDevice) {
    return Response.json({ error: 'Perangkat tidak ditemukan.' }, { status: 404 });
  }

  // Someone still has it: deleting would lose track of the ISP's property.
  const removed = await prisma.deviceAsset.deleteMany({
    where: { id, tenantId: user.tenantId, status: { notIn: ['INSTALLED', 'BORROWED', 'PENDING_HANDOVER'] } },
  });
  if (removed.count === 0) {
    return Response.json({ error: 'Perangkat masih terpasang di pelanggan atau dibawa teknisi. Kembalikan ke gudang dulu, baru hapus.' }, { status: 409 });
  }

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

const DEVICE_STATUSES = ['AVAILABLE', 'PENDING_HANDOVER', 'BORROWED', 'INSTALLED', 'DAMAGED', 'IN_REPAIR', 'RETIRED'];
