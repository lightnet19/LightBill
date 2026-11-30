import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const odcs = await prisma.odc.findMany({
      where: { tenantId: user.tenantId },
      include: {
        _count: {
          select: { odps: true }
        }
      },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      odcs,
    });
  } catch (error: any) {
    console.error('Error fetching ODCs:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat daftar ODC.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { action = 'create', id, name, location, lat, lng, capacity, notes } = body;

    if (action === 'create') {
      if (!name) {
        return NextResponse.json(
          { success: false, error: 'Nama ODC harus diisi.' },
          { status: 400 }
        );
      }

      const odc = await prisma.odc.create({
        data: {
          tenantId: user.tenantId,
          name,
          location: location || null,
          lat: lat ? parseFloat(lat) : null,
          lng: lng ? parseFloat(lng) : null,
          capacity: capacity ? parseInt(capacity) : 48,
          notes: notes || null,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_odc',
          detail: `Membuat ODC baru: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses membuat ODC baru.',
        odc,
      });
    }

    if (action === 'update') {
      if (!id || !name) {
        return NextResponse.json(
          { success: false, error: 'ID dan nama ODC harus diisi.' },
          { status: 400 }
        );
      }

      const updated = await prisma.odc.update({
        where: { id },
        data: {
          name,
          location: location || null,
          lat: lat ? parseFloat(lat) : null,
          lng: lng ? parseFloat(lng) : null,
          capacity: capacity ? parseInt(capacity) : 48,
          notes: notes || null,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_odc',
          detail: `Memperbarui ODC: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses memperbarui data ODC.',
        odc: updated,
      });
    }

    if (action === 'delete') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID ODC harus diisi.' },
          { status: 400 }
        );
      }

      const deleted = await prisma.odc.delete({
        where: { id },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'delete_odc',
          detail: `Menghapus ODC: ${deleted.name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses menghapus data ODC.',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error: any) {
    console.error('Error modifying ODC:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses data ODC.' },
      { status: 500 }
    );
  }
}
