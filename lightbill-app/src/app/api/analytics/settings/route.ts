import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      churnAlgorithmMode: true,
      churnAiApiKey: true,
    },
  });

  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  // Obfuscate the API key when sending to frontend
  const maskedKey = tenant.churnAiApiKey
    ? `${tenant.churnAiApiKey.slice(0, 4)}...${tenant.churnAiApiKey.slice(-4)}`
    : null;

  return NextResponse.json({
    churnAlgorithmMode: tenant.churnAlgorithmMode,
    churnAiApiKey: maskedKey,
    hasApiKey: !!tenant.churnAiApiKey,
  });
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { churnAlgorithmMode, churnAiApiKey } = body;

    const data: any = {};
    if (typeof churnAlgorithmMode === 'string') {
      data.churnAlgorithmMode = churnAlgorithmMode;
    }
    // Only update API key if it is explicitly provided and not the masked placeholder
    if (typeof churnAiApiKey === 'string') {
      if (churnAiApiKey.trim() === '') {
        data.churnAiApiKey = null;
      } else if (!churnAiApiKey.includes('...')) {
        data.churnAiApiKey = churnAiApiKey;
      }
    }

    const updated = await prisma.tenant.update({
      where: { id: user.tenantId },
      data,
      select: {
        churnAlgorithmMode: true,
        churnAiApiKey: true,
      },
    });

    const maskedKey = updated.churnAiApiKey
      ? `${updated.churnAiApiKey.slice(0, 4)}...${updated.churnAiApiKey.slice(-4)}`
      : null;

    return NextResponse.json({
      churnAlgorithmMode: updated.churnAlgorithmMode,
      churnAiApiKey: maskedKey,
      hasApiKey: !!updated.churnAiApiKey,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
