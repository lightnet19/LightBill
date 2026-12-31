import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { deviceId, customerId, consumables, description } = body;

  if (!customerId) {
    return Response.json({ error: 'ID Pelanggan wajib diisi.' }, { status: 400 });
  }

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId: user.tenantId },
  });

  if (!customer) {
    return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  }

  // Everything below happens in one transaction: an installation takes its
  // device and all its consumables, or nothing. Each change is conditional,
  // so concurrent installations can neither reuse a device nor push stock
  // below zero.
  try {
    const result = await prisma.$transaction(async (tx) => {
      let installedDevice = null;
      if (deviceId) {
        const device = await tx.deviceAsset.findFirst({ where: { id: deviceId, tenantId: user.tenantId } });
        if (!device) throw new InstallError(404, 'Perangkat tidak ditemukan.');

        // Technicians may only install devices assigned to them.
        if (device.staffId !== user.id && !can(user, Action.MANAGE_INVENTORY)) {
          throw new InstallError(403, 'Perangkat ini tidak ditugaskan kepada Anda.');
        }

        const taken = await tx.deviceAsset.updateMany({
          where: { id: deviceId, tenantId: user.tenantId, status: { in: ['BORROWED', 'AVAILABLE'] } },
          data: { status: 'INSTALLED', customerId }, // staffId stays: the technician who installed it
        });
        if (taken.count === 0) {
          throw new InstallError(400, `Device is not ready for installation (Current status: ${device.status})`);
        }
        installedDevice = await tx.deviceAsset.findUnique({ where: { id: deviceId } });

        await tx.inventoryLog.create({
          data: {
            tenantId: user.tenantId,
            assetType: 'DEVICE',
            deviceAssetId: deviceId,
            action: 'INSTALLED',
            actorId: user.id,
            referenceId: customerId,
            description: description || `Pemasangan perangkat di pelanggan ${customer.name}: ${device.brand} ${device.model} (SN: ${device.sn})`,
          },
        });
      }

      const consumedItems = [];
      if (consumables && Array.isArray(consumables)) {
        for (const item of consumables) {
          const { consumableId, quantity } = item;
          const qty = parseFloat(quantity);
          if (!consumableId || isNaN(qty) || qty <= 0) continue;

          const consumable = await tx.consumableStock.findFirst({ where: { id: consumableId, tenantId: user.tenantId } });
          if (!consumable) throw new InstallError(404, `Barang habis pakai tidak ditemukan: ${consumableId}`);

          const taken = await tx.consumableStock.updateMany({
            where: { id: consumableId, tenantId: user.tenantId, quantity: { gte: qty } },
            data: { quantity: { decrement: qty } },
          });
          if (taken.count === 0) {
            throw new InstallError(400, `Stok tidak mencukupi untuk ${consumable.name} (Stok saat ini: ${consumable.quantity} ${consumable.unit}, Pemakaian: ${qty} ${consumable.unit})`);
          }

          await tx.inventoryLog.create({
            data: {
              tenantId: user.tenantId,
              assetType: 'CONSUMABLE',
              consumableId,
              action: 'CONSUMED',
              quantityChange: -qty,
              actorId: user.id,
              referenceId: customerId,
              description: `Pemakaian ${qty} ${consumable.unit} untuk instalasi pelanggan ${customer.name}`,
            },
          });

          consumedItems.push({ id: consumableId, name: consumable.name, quantity: qty, unit: consumable.unit });
        }
      }
      return { installedDevice, consumedItems };
    });
    return Response.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof InstallError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

class InstallError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
