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
    return Response.json({ error: 'Customer ID is required' }, { status: 400 });
  }

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId: user.tenantId },
  });

  if (!customer) {
    return Response.json({ error: 'Customer not found' }, { status: 404 });
  }

  // 1. Process Device Installation if deviceId is provided
  let installedDevice = null;
  if (deviceId) {
    const device = await prisma.deviceAsset.findFirst({
      where: { id: deviceId, tenantId: user.tenantId },
    });

    if (!device) {
      return Response.json({ error: 'Device not found' }, { status: 404 });
    }

    // Technicians may only install devices assigned to them.
    if (device.staffId !== user.id && !can(user, Action.MANAGE_INVENTORY)) {
      return Response.json({ error: 'Perangkat ini tidak ditugaskan kepada Anda.' }, { status: 403 });
    }

    if (device.status !== 'BORROWED' && device.status !== 'AVAILABLE') {
      return Response.json({
        error: `Device is not ready for installation (Current status: ${device.status})`
      }, { status: 400 });
    }

    installedDevice = await prisma.deviceAsset.update({
      where: { id: deviceId, tenantId: user.tenantId },
      data: {
        status: 'INSTALLED',
        customerId: customerId,
        // keep staffId as the technician who did the installation
      },
    });

    await prisma.inventoryLog.create({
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

  // 2. Process Consumables usage if provided
  const consumedItems = [];
  if (consumables && Array.isArray(consumables)) {
    for (const item of consumables) {
      const { consumableId, quantity } = item;
      const qty = parseFloat(quantity);
      if (!consumableId || isNaN(qty) || qty <= 0) continue;

      const consumable = await prisma.consumableStock.findFirst({
        where: { id: consumableId, tenantId: user.tenantId },
      });

      if (!consumable) {
        continue;
      }

      if (consumable.quantity < qty) {
        return Response.json({
          error: `Stok tidak mencukupi untuk ${consumable.name} (Stok saat ini: ${consumable.quantity} ${consumable.unit}, Pemakaian: ${qty} ${consumable.unit})`
        }, { status: 400 });
      }

      const updatedConsumable = await prisma.consumableStock.update({
        where: { id: consumableId, tenantId: user.tenantId },
        data: {
          quantity: { decrement: qty },
        },
      });

      await prisma.inventoryLog.create({
        data: {
          tenantId: user.tenantId,
          assetType: 'CONSUMABLE',
          consumableId: consumableId,
          action: 'CONSUMED',
          quantityChange: -qty,
          actorId: user.id,
          referenceId: customerId,
          description: `Pemakaian ${qty} ${consumable.unit} untuk instalasi pelanggan ${customer.name}`,
        },
      });

      consumedItems.push({
        id: consumableId,
        name: consumable.name,
        quantity: qty,
        unit: consumable.unit,
      });
    }
  }

  return Response.json({
    success: true,
    installedDevice,
    consumedItems,
  });
}
