import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getOltClient } from '@/lib/olt/OltClientFactory';

export async function POST(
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
    const pingSuccess = await client.ping();
    const systemInfo = await client.getSystemInfo();
    await client.disconnect();

    return Response.json({
      success: pingSuccess,
      systemInfo,
    });
  } catch (error: any) {
    try {
      await client.disconnect();
    } catch {}
    return Response.json({
      success: false,
      error: error.message || 'Gagal terhubung ke OLT',
    }, { status: 500 });
  }
}
