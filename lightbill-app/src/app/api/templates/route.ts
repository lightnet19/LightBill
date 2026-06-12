import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  try {
    const templates = await prisma.template.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return Response.json(templates);
  } catch (err: any) {
    return Response.json({ error: 'Gagal memuat template pesan.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin' && user.role !== 'kasir') {
    return Response.json({ error: 'Hanya Admin dan Kasir yang dapat membuat template.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { title, content, type } = body;

    if (!title || !content || !type) {
      return Response.json({ error: 'Judul, konten, dan tipe template wajib diisi.' }, { status: 400 });
    }

    const template = await prisma.template.create({
      data: {
        tenantId: user.tenantId,
        title,
        content,
        type: type || 'reminder',
      },
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'whatsapp_save_template',
        detail: `Membuat template pesan baru: "${title}"`,
      },
    });

    return Response.json(template, { status: 201 });
  } catch (err: any) {
    return Response.json({ error: 'Gagal membuat template.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin' && user.role !== 'kasir') {
    return Response.json({ error: 'Hanya Admin dan Kasir yang dapat memperbarui template.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { id, title, content, type } = body;

    if (!id || !title || !content || !type) {
      return Response.json({ error: 'Data tidak lengkap.' }, { status: 400 });
    }

    // Verify ownership
    const existing = await prisma.template.findUnique({
      where: { id, tenantId: user.tenantId },
    });

    if (!existing) {
      return Response.json({ error: 'Template tidak ditemukan.' }, { status: 404 });
    }

    const template = await prisma.template.update({
      where: { id },
      data: { title, content, type },
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'whatsapp_save_template',
        detail: `Memperbarui template pesan: "${title}"`,
      },
    });

    return Response.json(template);
  } catch (err: any) {
    return Response.json({ error: 'Gagal memperbarui template.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin' && user.role !== 'kasir') {
    return Response.json({ error: 'Hanya Admin dan Kasir yang dapat menghapus template.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { id } = body;

    if (!id) {
      return Response.json({ error: 'ID template wajib diisi.' }, { status: 400 });
    }

    const existing = await prisma.template.findUnique({
      where: { id, tenantId: user.tenantId },
    });

    if (!existing) {
      return Response.json({ error: 'Template tidak ditemukan.' }, { status: 404 });
    }

    await prisma.template.delete({
      where: { id },
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'whatsapp_delete_template',
        detail: `Menghapus template pesan: "${existing.title}"`,
      },
    });

    return Response.json({ success: true, message: 'Template berhasil dihapus.' });
  } catch (err: any) {
    return Response.json({ error: 'Gagal menghapus template.' }, { status: 500 });
  }
}
