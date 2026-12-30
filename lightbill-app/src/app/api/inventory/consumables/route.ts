import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { contains } from '@/lib/text-search';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { searchParams } = new URL(req.url);
  const category = searchParams.get('category');
  const q = searchParams.get('q');

  const whereClause: Prisma.ConsumableStockWhereInput = { tenantId: user.tenantId };
  if (category) whereClause.category = category;
  if (q) {
    whereClause.name = contains(q);
  }

  const consumables = await prisma.consumableStock.findMany({
    where: whereClause,
    orderBy: { name: 'asc' },
  });

  return Response.json(consumables);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { category, name, quantity, unit, minStockLevel } = body;

  const initialQuantity = Number(quantity || 0);
  const minimum = Number(minStockLevel || 0);
  if (!Number.isFinite(initialQuantity) || initialQuantity < 0 || !Number.isFinite(minimum) || minimum < 0) {
    return Response.json({ error: 'Jumlah stok harus angka 0 atau lebih.' }, { status: 400 });
  }
  if (!category || typeof name !== 'string' || !name.trim() || unit === undefined) {
    return Response.json({ error: 'Missing required fields' }, { status: 400 });
  }

  // Check if name already exists for this tenant
  const existing = await prisma.consumableStock.findFirst({
    where: { tenantId: user.tenantId, name: name.trim(), category },
  });

  if (existing) {
    return Response.json({ error: 'Consumable with this name and category already exists' }, { status: 400 });
  }

  const consumable = await prisma.consumableStock.create({
    data: {
      tenantId: user.tenantId,
      category,
      name: name.trim(),
      quantity: initialQuantity,
      unit,
      minStockLevel: minimum,
    },
  });

  await prisma.inventoryLog.create({
    data: {
      tenantId: user.tenantId,
      assetType: 'CONSUMABLE',
      consumableId: consumable.id,
      action: 'ADDED',
      quantityChange: initialQuantity,
      actorId: user.id,
      description: `Stok barang baru didaftarkan: ${name} (Stok awal: ${initialQuantity} ${unit})`,
    },
  });

  return Response.json(consumable, { status: 201 });
}
