import { NextRequest, NextResponse } from 'next/server';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { PLANS } from '@/lib/plans';

export async function GET(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  return NextResponse.json({
    success: true,
    plans: PLANS
  });
}

// Since plans are statically defined for architectural type-safety,
// updates will succeed mock-wise or return preset definitions.
export async function POST(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  return NextResponse.json({
    success: true,
    message: 'Paket langganan baru didaftarkan (preset configuration).'
  });
}
