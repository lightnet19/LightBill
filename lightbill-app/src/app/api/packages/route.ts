import { NextRequest } from 'next/server';
import type { Package, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { requireAnyStaff, requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { isGone, isStillReferenced } from '@/lib/prisma-errors';
import { toMikrotikRate } from '@/lib/rate-limit-format';

function invalidPackage(body: { name?: unknown; speed?: unknown; profileName?: unknown; price?: unknown; validDays?: unknown; sharedUsers?: unknown; fupLimit?: unknown; fupRateLimit?: string }) {
  for (const [value, label] of [[body.validDays, 'Masa aktif'], [body.sharedUsers, 'Shared users'], [body.fupLimit, 'Batas FUP']]) {
    if (value !== undefined && value !== null && value !== '' && !(Number(value) >= 0)) {
      return Response.json({ error: `${label} tidak boleh negatif.` }, { status: 400 });
    }
    if (value && !Number.isInteger(Number(value))) {
      return Response.json({ error: `${label} harus bilangan bulat.` }, { status: 400 });
    }
  }
  // The forms require these, but the browser lets spaces through.
  if ([body.name, body.speed, body.profileName].some((v) => typeof v === 'string' && !v.trim())) {
    return Response.json({ error: 'Nama, kecepatan, dan profil paket harus diisi.' }, { status: 400 });
  }
  if (body.price !== undefined && (!Number.isInteger(body.price) || Number(body.price) < 0)) {
    return Response.json({ error: 'Harga paket harus bilangan bulat 0 atau lebih.' }, { status: 400 });
  }
  if (body.fupRateLimit && !toMikrotikRate(body.fupRateLimit)) {
    return Response.json({ error: 'Kecepatan setelah FUP tidak valid. Contoh: 2M/2M atau 2 Mbps.' }, { status: 400 });
  }
  return null;
}

/**
 * Customers already on the package keep the old profile or speed on the router
 * until their account is pushed again. Mark them: the network-ping cron applies
 * it, a few at a time, and restarts their sessions. RADIUS routers get the
 * speed at login, the others the profile name.
 */
async function markForSync(before: Package, after: Package): Promise<number> {
  const routers: Prisma.RouterWhereInput[] = [];
  if (after.profileName !== before.profileName) routers.push({ authMode: { not: 'radius' } });
  if (after.speed !== before.speed) routers.push({ authMode: 'radius' });
  if (routers.length === 0) return 0;
  const { count } = await prisma.customer.updateMany({
    where: {
      ...subscriberWhere,
      packageId: after.id, tenantId: after.tenantId, status: 'active', routerSyncPending: null,
      pppoeUser: { not: null }, router: { OR: routers },
    },
    data: { routerSyncPending: 'state' },
  });
  return count;
}

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  const packages = await prisma.package.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { customers: true } } },
    orderBy: { price: 'asc' },
  });
  return Response.json(packages);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  const body = await req.json();
  const invalid = invalidPackage(body);
  if (invalid) return invalid;
  const pkg = await prisma.package.create({
    data: { 
      tenantId: user.tenantId, 
      name: body.name, 
      speed: body.speed, 
      price: body.price, 
      profileName: body.profileName, 
      type: body.type || 'pppoe', 
      validDays: body.validDays || 30, 
      sharedUsers: body.sharedUsers || 1, 
      macLock: body.macLock ?? false,
      fupLimit: body.fupLimit !== undefined && body.fupLimit !== null && body.fupLimit !== '' ? parseInt(body.fupLimit) : null,
      fupRateLimit: toMikrotikRate(body.fupRateLimit),
      description: body.description || null 
    },
  });
  return Response.json(pkg, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  const body = await req.json();
  const invalid = invalidPackage(body);
  if (invalid) return invalid;
  const before = typeof body.id === 'string'
    ? await prisma.package.findFirst({ where: { id: body.id, tenantId: user.tenantId } })
    : null;
  if (!before) return Response.json({ error: 'Paket tidak ditemukan.' }, { status: 404 });
  const pkg = await prisma.package.update({
    where: { id: before.id },
    data: { 
      name: body.name, 
      speed: body.speed, 
      price: body.price, 
      profileName: body.profileName, 
      type: body.type, 
      validDays: body.validDays, 
      sharedUsers: body.sharedUsers, 
      macLock: body.macLock,
      fupLimit: body.fupLimit !== undefined && body.fupLimit !== null && body.fupLimit !== '' ? parseInt(body.fupLimit) : null,
      fupRateLimit: body.fupRateLimit === undefined ? undefined : toMikrotikRate(body.fupRateLimit),
      description: body.description, 
      isActive: body.isActive 
    },
  });
  const customersToSync = await markForSync(before, pkg);
  return Response.json({ ...pkg, customersToSync });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_BILLING);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  const { id } = await req.json();
  try {
    await prisma.package.delete({ where: { id, tenantId: user.tenantId } });
  } catch (err) {
    if (isGone(err)) return Response.json({ error: 'Paket ini sudah dihapus. Muat ulang halaman.' }, { status: 404 });
    if (!isStillReferenced(err)) throw err;
    return Response.json({ error: 'Paket masih dipakai pelanggan, voucher, atau pendaftaran. Pindahkan dulu, atau ubah status paket menjadi Nonaktif.' }, { status: 409 });
  }
  return Response.json({ success: true });
}
