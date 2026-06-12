import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function POST(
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
  const { quantityChange, action, reason } = body;

  const change = parseFloat(quantityChange);
  if (isNaN(change)) {
    return Response.json({ error: 'Invalid quantity change' }, { status: 400 });
  }

  const consumable = await prisma.consumableStock.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!consumable) {
    return Response.json({ error: 'Consumable item not found' }, { status: 404 });
  }

  const newQuantity = consumable.quantity + change;
  if (newQuantity < 0) {
    return Response.json({ error: 'Cannot reduce stock below 0' }, { status: 400 });
  }

  const updated = await prisma.consumableStock.update({
    where: { id, tenantId: user.tenantId },
    data: {
      quantity: newQuantity,
    },
  });

  await prisma.inventoryLog.create({
    data: {
      tenantId: user.tenantId,
      assetType: 'CONSUMABLE',
      consumableId: id,
      action: action || 'CONSUMED',
      quantityChange: change,
      actorId: user.id,
      description: reason || `Penyesuaian stok ${change > 0 ? '+' : ''}${change} ${consumable.unit} (Stok sekarang: ${newQuantity} ${consumable.unit})`,
    },
  });

  return Response.json(updated);
}
