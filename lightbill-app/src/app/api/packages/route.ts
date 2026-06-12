import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  const packages = await prisma.package.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { customers: true } } },
    orderBy: { price: 'asc' },
  });
  return Response.json(packages);
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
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
      description: body.description || null 
    },
  });
  return Response.json(pkg, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  const pkg = await prisma.package.update({
    where: { id: body.id, tenantId: user.tenantId },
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
      description: body.description, 
      isActive: body.isActive 
    },
  });
  return Response.json(pkg);
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await req.json();
  await prisma.package.delete({ where: { id, tenantId: user.tenantId } });
  return Response.json({ success: true });
}
