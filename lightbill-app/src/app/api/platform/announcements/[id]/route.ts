import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';
import { logPlatformAction } from '@/lib/platform-log';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    const body = await req.json();
    const { title, content, type, isActive } = body;

    const existing = await prisma.platformAnnouncement.findUnique({
      where: { id }
    });

    if (!existing) {
      return NextResponse.json({ error: 'Pengumuman tidak ditemukan.' }, { status: 404 });
    }

    const updated = await prisma.platformAnnouncement.update({
      where: { id },
      data: {
        title: title !== undefined ? title : existing.title,
        content: content !== undefined ? content : existing.content,
        type: type !== undefined ? type : existing.type,
        isActive: isActive !== undefined ? !!isActive : existing.isActive
      }
    });

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'update_announcement',
      targetId: id,
      targetType: 'announcement',
      details: { title: updated.title, isActive: updated.isActive }
    });

    return NextResponse.json({
      success: true,
      message: 'Pengumuman platform berhasil diperbarui.',
      announcement: updated
    });
  } catch (error: any) {
    console.error('[Platform Announcement ID PUT Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  const { id } = await params;

  try {
    const existing = await prisma.platformAnnouncement.findUnique({
      where: { id }
    });

    if (!existing) {
      return NextResponse.json({ error: 'Pengumuman tidak ditemukan.' }, { status: 404 });
    }

    await prisma.platformAnnouncement.delete({
      where: { id }
    });

    await logPlatformAction({
      req,
      adminId: admin.id,
      action: 'delete_announcement',
      targetId: id,
      targetType: 'announcement',
      details: { title: existing.title }
    });

    return NextResponse.json({
      success: true,
      message: 'Pengumuman platform berhasil dihapus.'
    });
  } catch (error: any) {
    console.error('[Platform Announcement ID DELETE Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
