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
  const deviceAssetId = searchParams.get('deviceAssetId');
  const consumableId = searchParams.get('consumableId');
  const action = searchParams.get('action');
  const q = searchParams.get('q');

  const whereClause: Prisma.InventoryLogWhereInput = { tenantId: user.tenantId };
  if (deviceAssetId) whereClause.deviceAssetId = deviceAssetId;
  if (consumableId) whereClause.consumableId = consumableId;
  if (action) whereClause.action = action;
  if (q) {
    whereClause.OR = [
      { description: contains(q) },
      { actor: { name: contains(q) } },
    ];
  }

  const logs = await prisma.inventoryLog.findMany({
    where: whereClause,
    include: {
      actor: { select: { id: true, name: true, role: true } },
      deviceAsset: { select: { id: true, brand: true, model: true, sn: true } },
      consumable: { select: { id: true, name: true, unit: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100, // Limit to recent 100 logs
  });

  return Response.json(logs);
}
