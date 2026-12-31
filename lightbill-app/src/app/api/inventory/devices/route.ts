import { parseDay } from '@/lib/time';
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
  const status = searchParams.get('status');
  const staffId = searchParams.get('staffId');
  const customerId = searchParams.get('customerId');
  const q = searchParams.get('q');

  const whereClause: Prisma.DeviceAssetWhereInput = { tenantId: user.tenantId };
  if (category) whereClause.category = category;
  if (status) whereClause.status = status;
  if (staffId) whereClause.staffId = staffId === 'null' ? null : staffId;
  if (customerId) whereClause.customerId = customerId === 'null' ? null : customerId;
  if (q) {
    whereClause.OR = [
      { sn: contains(q) },
      { macAddress: contains(q) },
      { brand: contains(q) },
      { model: contains(q) },
    ];
  }

  const devices = await prisma.deviceAsset.findMany({
    where: whereClause,
    include: {
      staff: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return Response.json(devices);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_INVENTORY);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const { category, brand, model, items, supplier, purchaseDate, warrantyExpiry, notes } = body;

  if (!category || !brand || !model || !items || !Array.isArray(items) || items.length === 0) {
    return Response.json({ error: 'Data wajib belum lengkap.' }, { status: 400 });
  }

  if (items.length > MAX_ITEMS) {
    return Response.json({ error: `Maksimal ${MAX_ITEMS} perangkat sekali input.` }, { status: 400 });
  }
  for (const d of [purchaseDate, warrantyExpiry]) {
    if (d && !parseDay(d, user.timezone)) {
      return Response.json({ error: 'Tanggal tidak valid.' }, { status: 400 });
    }
  }

  const createdDevices = [];
  const errors = [];

  for (const item of items) {
    if (!item || typeof item.sn !== 'string' || !item.sn.trim()) {
      errors.push('Serial Number wajib diisi untuk semua perangkat.');
      continue;
    }
    const existing = await prisma.deviceAsset.findFirst({
      where: { tenantId: user.tenantId, sn: item.sn.trim() },
    });
    if (existing) {
      errors.push(`Serial Number ${item.sn} sudah terdaftar.`);
      continue;
    }

    const device = await prisma.deviceAsset.create({
      data: {
        tenantId: user.tenantId,
        category,
        brand,
        model,
        sn: item.sn.trim(),
        macAddress: item.macAddress ? item.macAddress.trim() : null,
        status: 'AVAILABLE',
        supplier: supplier || null,
        purchaseDate: purchaseDate ? parseDay(purchaseDate, user.timezone) : null,
        warrantyExpiry: warrantyExpiry ? parseDay(warrantyExpiry, user.timezone) : null,
        notes: notes || null,
      },
    });

    await prisma.inventoryLog.create({
      data: {
        tenantId: user.tenantId,
        assetType: 'DEVICE',
        deviceAssetId: device.id,
        action: 'ADDED',
        actorId: user.id,
        description: `Perangkat baru didaftarkan: ${brand} ${model} (SN: ${item.sn.trim()})`,
      },
    });

    createdDevices.push(device);
  }

  return Response.json({ success: true, count: createdDevices.length, created: createdDevices, errors });
}

const MAX_ITEMS = 500;
