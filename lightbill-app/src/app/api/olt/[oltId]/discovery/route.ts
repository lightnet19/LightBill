import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getOltClient } from '@/lib/olt/OltClientFactory';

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

  const client = getOltClient(olt);
  try {
    await client.connect();
    const onts = await client.getUnconfiguredOnts();
    await client.disconnect();
    return Response.json(onts);
  } catch (error: any) {
    try {
      await client.disconnect();
    } catch {}
    return Response.json({
      error: error.message || 'Gagal mengambil data unconfigured ONT dari OLT',
    }, { status: 500 });
  }
}
