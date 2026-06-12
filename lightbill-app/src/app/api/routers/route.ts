import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { encrypt, decrypt } from '@/lib/crypto';
import { can, Action } from '@/lib/permissions';
import { verifyRouterLimit, verifySubscriptionActive } from '@/lib/subscription-guard';


export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  if (!can(user.role, Action.VIEW_NETWORK)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  const routers = await prisma.router.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { customers: true } } },
    orderBy: { name: 'asc' },
  });
  const decryptedRouters = routers.map((r: any) => ({
    ...r,
    password: decrypt(r.password)
  }));
  return Response.json(decryptedRouters);
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  if (!can(user.role, Action.MANAGE_NETWORK)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();

  // Limit check before router creation
  const limitCheck = await verifyRouterLimit(user.tenantId);
  if (!limitCheck.allowed) {
    return Response.json({ error: `Limit router terlampaui. Batas maksimal paket Anda adalah ${limitCheck.max} router. Silakan upgrade paket Anda.` }, { status: 402 });
  }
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
  
  // Return decrypted password to UI
  const responseRouter = { ...router, password: body.password };
  return Response.json(responseRouter, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  if (!can(user.role, Action.MANAGE_NETWORK)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  const encryptedPassword = body.password ? encrypt(body.password) : undefined;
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
      radiusSecret: body.radiusSecret || null,
      nasIpAddress: body.nasIpAddress || null,
      coaPort: body.coaPort ? parseInt(body.coaPort) : 3799
    },
  });
  
  // Return decrypted password to UI
  const responseRouter = { ...router, password: body.password };
  return Response.json(responseRouter);
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  if (!can(user.role, Action.MANAGE_NETWORK)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await req.json();
  await prisma.router.delete({ where: { id, tenantId: user.tenantId } });
  return Response.json({ success: true });
}
