import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, requireAnyStaff, requireStaff } from '@/lib/auth';
import { decryptOrNull, encrypt } from '@/lib/crypto';
import { can, Action } from '@/lib/permissions';
import { isStillReferenced } from '@/lib/prisma-errors';


export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  // Customer staff (e.g. kasir) need router names to show and assign
  // customers, but nothing about the devices themselves.
  if (!can(user, Action.VIEW_NETWORK)) {
    if (!can(user, Action.VIEW_CUSTOMERS)) return forbidden();
    const names = await prisma.router.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, name: true, authMode: true },
      orderBy: { name: 'asc' },
    });
    return Response.json(names);
  }

  const routers = await prisma.router.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { customers: true } } },
    orderBy: { name: 'asc' },
  });
  // Device credentials and integration secrets only for VIEW_DEVICE_CREDENTIALS.
  const showCredentials = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  const decryptedRouters = routers.map((r) => showCredentials
    ? { ...r, password: decryptOrNull(r.password) }
    : { ...r, password: undefined, syncToken: undefined, radiusSecret: undefined });
  return Response.json(decryptedRouters);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  const body = await req.json();

  const encryptedPassword = encrypt(body.password);
  const router = await prisma.router.create({
    data: { 
      tenantId: user.tenantId, 
      name: body.name, 
      host: body.host, 
      port: body.port || 443, 
      username: body.username, 
      password: encryptedPassword, 
      version: body.version || 'v7', 
      bridgeUrl: body.bridgeUrl || null, 
      publicHost: body.publicHost || null,
      publicPort: body.publicPort ? parseInt(body.publicPort) : null,
      vpnHost: body.vpnHost || null,
      vpnPort: body.vpnPort ? parseInt(body.vpnPort) : null,
      tunnelUrl: body.tunnelUrl || null,
      connectionMode: body.connectionMode || 'auto',
      location: body.location || null, 
      notes: body.notes || null,
      authMode: body.authMode || 'local',
      radiusSecret: body.radiusSecret || null,
      nasIpAddress: body.nasIpAddress || null,
      coaPort: body.coaPort ? parseInt(body.coaPort) : 3799
    },
  });
  await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'router_create', detail: `Menambah router ${router.name}` } });
  
  const responseRouter = can(user, Action.VIEW_DEVICE_CREDENTIALS)
    ? { ...router, password: body.password }
    : { ...router, password: undefined, syncToken: undefined, radiusSecret: undefined };
  return Response.json(responseRouter, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();
  const encryptedPassword = body.password ? encrypt(body.password) : undefined;
  // Staff who cannot see a secret send its field back empty: that is not a
  // request to erase it.
  const showCredentials = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  const router = await prisma.router.update({
    where: { id: body.id, tenantId: user.tenantId },
    data: { 
      name: body.name, 
      host: body.host, 
      port: body.port, 
      username: body.username, 
      password: encryptedPassword, 
      version: body.version, 
      bridgeUrl: body.bridgeUrl, 
      publicHost: body.publicHost || null,
      publicPort: body.publicPort ? parseInt(body.publicPort) : null,
      vpnHost: body.vpnHost || null,
      vpnPort: body.vpnPort ? parseInt(body.vpnPort) : null,
      tunnelUrl: body.tunnelUrl || null,
      connectionMode: body.connectionMode || 'auto',
      location: body.location, 
      notes: body.notes,
      authMode: body.authMode || 'local',
      radiusSecret: body.radiusSecret || (showCredentials ? null : undefined),
      nasIpAddress: body.nasIpAddress || null,
      coaPort: body.coaPort ? parseInt(body.coaPort) : 3799
    },
  });

  // The same fields GET hides stay hidden here.
  const responseRouter = showCredentials
    ? { ...router, password: body.password }
    : { ...router, password: undefined, syncToken: undefined, radiusSecret: undefined };
  return Response.json(responseRouter);
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { id } = await req.json();
  try {
    await prisma.router.delete({ where: { id, tenantId: user.tenantId } });
  } catch (err) {
    if (!isStillReferenced(err)) throw err;
    return Response.json({ error: 'Router masih dipakai pelanggan, voucher, atau pendaftaran. Pindahkan dulu sebelum menghapus.' }, { status: 409 });
  }
  return Response.json({ success: true });
}
