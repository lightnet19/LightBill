import type { OntStatusInfo } from '@/lib/olt/types';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { OltInputError, validateOntRegisterParams } from '@/lib/olt/validate';
import { redactCustomer } from '@/lib/redact';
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

  return Response.json(onts.map((o) => ({ ...o, customer: redactCustomer(o.customer, user) })));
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
    return Response.json({ error: 'Parameter registrasi belum lengkap.' }, { status: 400 });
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
    return Response.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }
  // Link only to this ISP's own customer, and check before touching the OLT.
  if (customerId && !(await prisma.customer.findFirst({ where: { id: customerId, tenantId: user.tenantId }, select: { id: true } }))) {
    return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  }

  // Checked before the OLT is touched: a refusal by the database afterwards
  // would leave the ONT registered on the device but unknown here.
  if (await prisma.ontDevice.findFirst({ where: { oltId, OR: [{ sn }, { ponPort, onuId: parseInt(onuId) }] }, select: { id: true } })) {
    return Response.json({ error: 'Serial number atau nomor ONU ini sudah terdaftar di OLT tersebut.' }, { status: 409 });
  }
  if (customerId && (await prisma.ontDevice.findUnique({ where: { customerId }, select: { id: true } }))) {
    return Response.json({ error: 'Pelanggan ini sudah memiliki ONT.' }, { status: 409 });
  }

  // 2. Perform physical registration via OLT Client
  const client = getOltClient(olt);
  let undo = false; // on the OLT, but not (yet) in the database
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
    }, () => { undo = true; });
    
    // Attempt to poll optical power immediately
    let initialStatus: Pick<OntStatusInfo, 'status' | 'rxPower' | 'txPower'> = { status: 'online', rxPower: null, txPower: null };
    try {
      initialStatus = await client.getOntStatus(ponPort, parseInt(onuId));
    } catch {}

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
    undo = false;
    await client.disconnect().catch(() => {});

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'ont_register',
        detail: `Registrasi ONT ${sn} di OLT ${olt.name} (${ponPort}:${onuId})`,
      },
    });

    return Response.json({ ...ontDevice, customer: redactCustomer(ontDevice.customer, user) }, { status: 201 });
  } catch (error) {
    // Half registered: without this the next attempt is refused as a duplicate.
    if (undo) {
      await client.deleteOnt(ponPort, parseInt(onuId)).catch((err) =>
        console.error(`[ONT] ${sn} masih tertinggal di OLT ${olt.name} (${ponPort}:${onuId}); hapus manual:`, err));
    }
    try {
      await client.disconnect();
    } catch {}
    return serverError(error, 'api/olt/[oltId]/ont', 'Gagal meregistrasikan ONT pada OLT perangkat fisik');
  }
}
