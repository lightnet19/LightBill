import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { decryptOrNull, encrypt } from '@/lib/crypto';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });

  if (!olt) {
    return Response.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }

  // Device credentials only for VIEW_DEVICE_CREDENTIALS.
  const showCredentials = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  const decryptedOlt = {
    ...olt,
    username: decryptOrNull(olt.username),
    password: showCredentials ? decryptOrNull(olt.password) : undefined,
    enablePass: showCredentials && olt.enablePass ? decryptOrNull(olt.enablePass) : null,
    agentToken: showCredentials && olt.agentToken ? decryptOrNull(olt.agentToken) : null,
  };

  return Response.json(decryptedOlt);
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const body = await req.json();

  const dataToUpdate: Prisma.OltDeviceUpdateInput = {
    name: body.name,
    vendor: body.vendor,
    model: body.model || null,
    host: body.host,
    port: body.port ? parseInt(body.port) : 23,
    protocol: body.protocol || 'telnet',
    connectMode: body.connectMode || 'direct',
    vpnType: body.vpnType || null,
    vpnNotes: body.vpnNotes || null,
    agentUrl: body.agentUrl || null,
    isActive: body.isActive !== undefined ? body.isActive : true,
  };

  if (body.username) {
    dataToUpdate.username = encrypt(body.username);
  }
  if (body.password) {
    dataToUpdate.password = encrypt(body.password);
  }
  // Staff without credential access never see these and their form sends them
  // empty, so only staff who see them can clear one. null/undefined keeps it.
  const canClear = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  if (typeof body.enablePass === 'string' && (body.enablePass || canClear)) {
    dataToUpdate.enablePass = body.enablePass ? encrypt(body.enablePass) : null;
  }
  if (typeof body.agentToken === 'string' && (body.agentToken || canClear)) {
    dataToUpdate.agentToken = body.agentToken ? encrypt(body.agentToken) : null;
  }

  if (!(await prisma.oltDevice.findFirst({ where: { id: oltId, tenantId: user.tenantId }, select: { id: true } }))) {
    return Response.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }
  const olt = await prisma.oltDevice.update({
    where: { id: oltId, tenantId: user.tenantId },
    data: dataToUpdate,
  });

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'olt_update',
      detail: `Mengubah OLT ${olt.name}`,
    },
  });

  const showCredentials = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  const responseOlt = {
    ...olt,
    username: decryptOrNull(olt.username),
    password: showCredentials ? decryptOrNull(olt.password) : undefined,
    enablePass: showCredentials && olt.enablePass ? decryptOrNull(olt.enablePass) : null,
    agentToken: showCredentials && olt.agentToken ? decryptOrNull(olt.agentToken) : null,
  };

  return Response.json(responseOlt);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });

  if (!olt) {
    return Response.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }

  await prisma.oltDevice.delete({
    where: { id: oltId },
  });

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'olt_delete',
      detail: `Menghapus OLT ${olt.name}`,
    },
  });

  return Response.json({ success: true });
}
