import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { id } = await params;
  const body = await req.json();
  const { quantityChange, action, reason } = body;

  const change = parseFloat(quantityChange);
  if (!Number.isFinite(change) || change === 0) {
    return Response.json({ error: 'Perubahan jumlah tidak valid.' }, { status: 400 });
  }
  if (action !== undefined && !/^[A-Z_]{1,30}$/.test(String(action))) {
    return Response.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  }

  const consumable = await prisma.consumableStock.findFirst({
    where: { id, tenantId: user.tenantId },
  });

  if (!consumable) {
    return Response.json({ error: 'Barang habis pakai tidak ditemukan.' }, { status: 404 });
  }

  // Conditional, so two adjustments at once both count and never go below 0.
  const changed = await prisma.consumableStock.updateMany({
    where: { id, tenantId: user.tenantId, ...(change < 0 ? { quantity: { gte: -change } } : {}) },
    data: { quantity: { increment: change } },
  });
  if (changed.count === 0) {
    return Response.json({ error: 'Stok tidak boleh kurang dari 0.' }, { status: 400 });
  }
  const updated = await prisma.consumableStock.findUniqueOrThrow({ where: { id } });
  const newQuantity = updated.quantity;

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
