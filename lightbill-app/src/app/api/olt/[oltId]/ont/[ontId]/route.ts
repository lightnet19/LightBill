import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getOltClient } from '@/lib/olt/OltClientFactory';
import { redactCustomer } from '@/lib/redact';
import { errorMessage } from '@/lib/errors';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId, ontId } = await params;

  // 1. Get database ONT and OLT record
  const ont = await prisma.ontDevice.findFirst({
    where: {
      id: ontId,
      oltId,
      olt: { tenantId: user.tenantId },
    },
    include: {
      olt: true,
      customer: true,
    },
  });

  if (!ont) {
    return Response.json({ error: 'ONT tidak ditemukan.' }, { status: 404 });
  }

  // 2. Poll live status from OLT client
  const client = getOltClient(ont.olt);
  try {
    await client.connect();
    const liveStatus = await client.getOntStatus(ont.ponPort, ont.onuId || 0);
    await client.disconnect();

    // 3. Update database with live optical info
    const updatedOnt = await prisma.ontDevice.update({
      where: { id: ontId },
      data: {
        status: liveStatus.status,
        rxPower: liveStatus.rxPower,
        txPower: liveStatus.txPower,
        lastPolled: new Date(),
      },
      include: {
        customer: true,
      },
    });

    return Response.json({ ...updatedOnt, customer: redactCustomer(updatedOnt.customer, user) });
  } catch (error) {
    try {
      await client.disconnect();
    } catch {}
    // If physical fetch fails, return cached database info
    const { olt: _olt, ...cached } = ont; // the OLT record holds its credentials
    return Response.json({
      ...cached,
      customer: redactCustomer(ont.customer, user),
      error: `Gagal memperbarui status live: ${errorMessage(error) || 'koneksi error'}`
    });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string; ontId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId, ontId } = await params;

  const ont = await prisma.ontDevice.findFirst({
    where: {
      id: ontId,
      oltId,
      olt: { tenantId: user.tenantId },
    },
    include: {
      olt: true,
    },
  });

  if (!ont) {
    return Response.json({ error: 'ONT tidak ditemukan.' }, { status: 404 });
  }

  // `recordOnly=1`: the OLT is gone or no longer knows this ONT. Without it the
  // record would stay for good, and block the customer from getting a new ONT.
  const recordOnly = req.nextUrl.searchParams.get('recordOnly') === '1';
  if (!recordOnly) {
    let client;
    try {
      client = getOltClient(ont.olt);
      await client.connect();
      await client.deleteOnt(ont.ponPort, ont.onuId || 0);
      await client.disconnect();
    } catch (error) {
      await client?.disconnect().catch(() => {});
      return Response.json({
        error: `Gagal menghapus ONT di perangkat OLT fisik: ${errorMessage(error)}`,
        canRemoveRecord: true,
      }, { status: 502 });
    }
  }

  // Delete from database
  await prisma.ontDevice.delete({
    where: { id: ontId },
  });

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'ont_delete',
      detail: `Menghapus ONT ${ont.sn} dari OLT ${ont.olt.name} (${ont.ponPort}:${ont.onuId})${recordOnly ? '. Hanya dari database; registrasi di OLT tidak disentuh' : ''}`,
    },
  });

  return Response.json({ success: true });
}
