import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { encrypt, decrypt } from '@/lib/crypto';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const olts = await prisma.oltDevice.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { ontDevices: true } } },
    orderBy: { name: 'asc' },
  });

  const decryptedOlts = olts.map((o: any) => ({
    ...o,
    username: decrypt(o.username),
    password: decrypt(o.password),
    enablePass: o.enablePass ? decrypt(o.enablePass) : null,
    agentToken: o.agentToken ? decrypt(o.agentToken) : null,
  }));

  return Response.json(decryptedOlts);
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json();

  const encryptedUsername = encrypt(body.username);
  const encryptedPassword = encrypt(body.password);
  const encryptedEnablePass = body.enablePass ? encrypt(body.enablePass) : null;
  const encryptedAgentToken = body.agentToken ? encrypt(body.agentToken) : null;

  const olt = await prisma.oltDevice.create({
    data: {
      tenantId: user.tenantId,
      name: body.name,
      vendor: body.vendor,
      model: body.model || null,
      host: body.host,
      port: body.port ? parseInt(body.port) : 23,
      username: encryptedUsername,
      password: encryptedPassword,
      enablePass: encryptedEnablePass,
      protocol: body.protocol || 'telnet',
      connectMode: body.connectMode || 'direct',
      vpnType: body.vpnType || null,
      vpnNotes: body.vpnNotes || null,
      agentUrl: body.agentUrl || null,
      agentToken: encryptedAgentToken,
      isActive: body.isActive !== undefined ? body.isActive : true,
    },
  });

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'olt_create',
      detail: `Menambah OLT ${olt.name} (${olt.vendor})`,
    },
  });

  const responseOlt = {
    ...olt,
    username: body.username,
    password: body.password,
    enablePass: body.enablePass || null,
    agentToken: body.agentToken || null,
  };

  return Response.json(responseOlt, { status: 201 });
}
