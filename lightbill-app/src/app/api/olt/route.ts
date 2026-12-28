import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { decryptOrNull, encrypt } from '@/lib/crypto';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const olts = await prisma.oltDevice.findMany({
    where: { tenantId: user.tenantId },
    include: { _count: { select: { ontDevices: true } } },
    orderBy: { name: 'asc' },
  });

  // Device credentials only for VIEW_DEVICE_CREDENTIALS.
  const showCredentials = can(user, Action.VIEW_DEVICE_CREDENTIALS);
  const decryptedOlts = olts.map((o) => ({
    ...o,
    username: decryptOrNull(o.username),
    password: showCredentials ? decryptOrNull(o.password) : undefined,
    enablePass: showCredentials && o.enablePass ? decryptOrNull(o.enablePass) : null,
    agentToken: showCredentials && o.agentToken ? decryptOrNull(o.agentToken) : null,
  }));

  return Response.json(decryptedOlts);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();

  for (const field of ['name', 'vendor', 'host', 'username', 'password'] as const) {
    if (typeof body[field] !== 'string' || !body[field].trim()) {
      return Response.json({ error: 'Nama, vendor, host, username, dan password OLT wajib diisi.' }, { status: 400 });
    }
  }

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
