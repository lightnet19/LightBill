import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';

export async function GET(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || '';
    const action = searchParams.get('action') || '';
    
    // Build query conditions
    const where: any = {};

    if (action) {
      where.action = action;
    }

    if (search) {
      where.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { targetType: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } },
        { ipAddress: { contains: search, mode: 'insensitive' } },
        {
          admin: {
            name: { contains: search, mode: 'insensitive' }
          }
        }
      ];
    }

    const logs = await prisma.platformLog.findMany({
      where,
      include: {
        admin: {
          select: {
            name: true,
            email: true,
            role: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      },
      take: 100 // limit to 100 logs
    });

    return NextResponse.json({
      success: true,
      logs
    });
  } catch (error: any) {
    console.error('[Platform Logs GET Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
