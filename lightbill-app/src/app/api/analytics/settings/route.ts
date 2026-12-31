import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_SETTINGS);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      churnAlgorithmMode: true,
      churnAiApiKey: true,
    },
  });

  if (!tenant) {
    return NextResponse.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });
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
  const guard = await requireStaff(req, Action.MANAGE_SETTINGS);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  try {
    const body = await req.json();
    const { churnAlgorithmMode, churnAiApiKey } = body;

    const data: Prisma.TenantUpdateInput = {};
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
  } catch (error) {
    return serverError(error, 'api/analytics/settings', 'Terjadi kesalahan internal sistem.');
  }
}
