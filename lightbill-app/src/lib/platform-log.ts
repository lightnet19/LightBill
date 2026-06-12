import prisma from '@/lib/prisma';
import { NextRequest } from 'next/server';

export async function logPlatformAction({
  req,
  adminId,
  action,
  targetId,
  targetType,
  details
}: {
  req: NextRequest;
  adminId: string;
  action: string;
  targetId?: string;
  targetType?: string;
  details?: string | object;
}) {
  try {
    const ipAddress = req.headers?.get('x-forwarded-for') || '127.0.0.1';
    await prisma.platformLog.create({
      data: {
        adminId,
        action,
        targetId,
        targetType,
        details: typeof details === 'object' ? JSON.stringify(details) : details,
        ipAddress
      }
    });
  } catch (error) {
    console.error('[Platform Log Error]', error);
  }
}
