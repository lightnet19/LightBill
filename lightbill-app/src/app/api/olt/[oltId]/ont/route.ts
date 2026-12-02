import type { OntStatusInfo } from '@/lib/olt/types';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { OltInputError, validateOntRegisterParams } from '@/lib/olt/validate';
import { serverError } from '@/lib/http';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const onts = await prisma.ontDevice.findMany({
    where: { 
      oltId, 
      olt: { tenantId: user.tenantId } 
    },
    include: { 
      customer: true 
    },
    orderBy: { 
      ponPort: 'asc' 
    },
  });

  return Response.json(onts);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const body = await req.json();

  const { sn, ponPort, onuId, onuType, vlan, lineProfile, srvProfile, customerId } = body;

  if (!sn || !ponPort || onuId === undefined || !onuType || !vlan) {
    return Response.json({ error: 'Missing required registration parameters' }, { status: 400 });
  }
  try {
    validateOntRegisterParams({ sn, ponPort, onuId, onuType, vlan, lineProfile, srvProfile });
  } catch (err) {
    if (err instanceof OltInputError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }

  // 1. Get OLT configuration
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });

  if (!olt) {
    return Response.json({ error: 'OLT not found' }, { status: 404 });
  }
  // Link only to this ISP's own customer, and check before touching the OLT.
  if (customerId && !(await prisma.customer.findFirst({ where: { id: customerId, tenantId: user.tenantId }, select: { id: true } }))) {
    return Response.json({ error: 'Customer not found' }, { status: 404 });
  }

  // 2. Perform physical registration via OLT Client
  const client = getOltClient(olt);
  try {
    await client.connect();
    await client.registerOnt({
      sn,
      ponPort,
      onuId: parseInt(onuId),
      onuType,
      vlan: parseInt(vlan),
      lineProfile,
      srvProfile,
    });
    
    // Attempt to poll optical power immediately
    let initialStatus: Pick<OntStatusInfo, 'status' | 'rxPower' | 'txPower'> = { status: 'online', rxPower: null, txPower: null };
    try {
      initialStatus = await client.getOntStatus(ponPort, parseInt(onuId));
    } catch {}

    await client.disconnect();

    // 3. Save to database
    const ontDevice = await prisma.ontDevice.create({
      data: {
        oltId: olt.id,
        customerId: customerId || null,
        sn,
        ponPort,
        onuId: parseInt(onuId),
        onuType,
        vlan: parseInt(vlan),
        lineProfile: lineProfile || null,
        srvProfile: srvProfile || null,
        status: initialStatus.status || 'online',
        rxPower: initialStatus.rxPower,
        txPower: initialStatus.txPower,
        lastPolled: new Date(),
      },
      include: {
        customer: true,
      },
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'ont_register',
        detail: `Registrasi ONT ${sn} di OLT ${olt.name} (${ponPort}:${onuId})`,
      },
    });

    return Response.json(ontDevice, { status: 201 });
  } catch (error) {
    try {
      await client.disconnect();
    } catch {}
    return serverError(error, 'api/olt/[oltId]/ont', 'Gagal meregistrasikan ONT pada OLT perangkat fisik');
  }
}
