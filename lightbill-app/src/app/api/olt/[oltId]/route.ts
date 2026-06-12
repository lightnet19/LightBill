import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { encrypt, decrypt } from '@/lib/crypto';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const { oltId } = await params;
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });

  if (!olt) {
    return Response.json({ error: 'OLT not found' }, { status: 404 });
  }

  const decryptedOlt = {
    ...olt,
    username: decrypt(olt.username),
    password: decrypt(olt.password),
    enablePass: olt.enablePass ? decrypt(olt.enablePass) : null,
    agentToken: olt.agentToken ? decrypt(olt.agentToken) : null,
  };

  return Response.json(decryptedOlt);
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

  const { oltId } = await params;
  const body = await req.json();

  const dataToUpdate: any = {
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
  if (body.enablePass !== undefined) {
    dataToUpdate.enablePass = body.enablePass ? encrypt(body.enablePass) : null;
  }
  if (body.agentToken !== undefined) {
    dataToUpdate.agentToken = body.agentToken ? encrypt(body.agentToken) : null;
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

  const responseOlt = {
    ...olt,
    username: body.username || decrypt(olt.username),
    password: body.password || decrypt(olt.password),
    enablePass: body.enablePass || (olt.enablePass ? decrypt(olt.enablePass) : null),
    agentToken: body.agentToken || (olt.agentToken ? decrypt(olt.agentToken) : null),
  };

  return Response.json(responseOlt);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

  const { oltId } = await params;
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });

  if (!olt) {
    return Response.json({ error: 'OLT not found' }, { status: 404 });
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
