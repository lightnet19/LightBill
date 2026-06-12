import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { logPlatformAction } from '@/lib/platform-log';

export async function GET(req: NextRequest) {
  // Let this be accessible by both platform admins (to manage) and staff (to view banner)
  try {
    const admin = await getAuthPlatformAdmin(req);
    
    let announcements;
    if (admin) {
      // Platform admin gets all announcements
      announcements = await prisma.platformAnnouncement.findMany({
        orderBy: { createdAt: 'desc' }
      });
    } else {
      // Normal users only get active announcements
      announcements = await prisma.platformAnnouncement.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' }
      });
    }

    return NextResponse.json({
      success: true,
      announcements
    });
  } catch (error: any) {
    console.error('[Platform Announcements GET Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  try {
    const body = await req.json();
    const { title, content, type = 'info', isActive = true } = body;

    if (!title || !content) {
      return NextResponse.json({ error: 'Judul dan konten pengumuman wajib diisi.' }, { status: 400 });
    }

    const announcement = await prisma.platformAnnouncement.create({
      data: {
        title,
        content,
        type,
        isActive: !!isActive
      }
    });

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'create_announcement',
      targetId: announcement.id,
      targetType: 'announcement',
      details: { title: announcement.title, type: announcement.type }
    });

    return NextResponse.json({
      success: true,
      message: 'Pengumuman platform berhasil dibuat.',
      announcement
    }, { status: 201 });
  } catch (error: any) {
    console.error('[Platform Announcements POST Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
