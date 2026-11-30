import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const odps = await prisma.odp.findMany({
      where: { tenantId: user.tenantId },
      include: {
        odc: {
          select: { name: true }
        },
        customers: {
          select: { id: true, name: true, odpPort: true, status: true, attenuation: true }
        }
      },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      odps,
    });
  } catch (error: any) {
    console.error('Error fetching ODPs:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat daftar ODP.' },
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
    const { action = 'create', id, name, odcId, location, lat, lng, capacity, notes } = body;

    if (action === 'create') {
      if (!name) {
        return NextResponse.json(
          { success: false, error: 'Nama ODP harus diisi.' },
          { status: 400 }
        );
      }

      const odp = await prisma.odp.create({
        data: {
          tenantId: user.tenantId,
          odcId: odcId || null,
          name,
          location: location || null,
          lat: lat ? parseFloat(lat) : null,
          lng: lng ? parseFloat(lng) : null,
          capacity: capacity ? parseInt(capacity) : 8,
          notes: notes || null,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_odp',
          detail: `Membuat ODP baru: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses membuat ODP baru.',
        odp,
      });
    }

    if (action === 'update') {
      if (!id || !name) {
        return NextResponse.json(
          { success: false, error: 'ID dan nama ODP harus diisi.' },
          { status: 400 }
        );
      }

      const updated = await prisma.odp.update({
        where: { id },
        data: {
          odcId: odcId || null,
          name,
          location: location || null,
          lat: lat ? parseFloat(lat) : null,
          lng: lng ? parseFloat(lng) : null,
          capacity: capacity ? parseInt(capacity) : 8,
          notes: notes || null,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_odp',
          detail: `Memperbarui ODP: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses memperbarui data ODP.',
        odp: updated,
      });
    }

    if (action === 'delete') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID ODP harus diisi.' },
          { status: 400 }
        );
      }

      const deleted = await prisma.odp.delete({
        where: { id },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'delete_odp',
          detail: `Menghapus ODP: ${deleted.name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses menghapus data ODP.',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error: any) {
    console.error('Error modifying ODP:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses data ODP.' },
      { status: 500 }
    );
  }
}
