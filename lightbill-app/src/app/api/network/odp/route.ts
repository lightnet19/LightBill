import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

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
  } catch (error) {
    console.error('Error fetching ODPs:', error);
    return serverError(error, 'api/network/odp', 'Gagal memuat daftar ODP.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { action = 'create', id, name, odcId, location, lat, lng, capacity, notes } = body;

    if (capacity && !(Number(capacity) >= 1)) {
      return NextResponse.json({ success: false, error: 'Kapasitas harus 1 atau lebih.' }, { status: 400 });
    }

    // An ODP can only hang off this ISP's own ODC.
    if (odcId && !(await prisma.odc.findFirst({ where: { id: odcId, tenantId: user.tenantId }, select: { id: true } }))) {
      return NextResponse.json({ success: false, error: 'ODC tidak ditemukan.' }, { status: 400 });
    }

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

      // Only this ISP's own records (an id from another ISP used to work).
      if (!(await prisma.odp.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: 'ODP tidak ditemukan.' }, { status: 404 });
      }
      // A port above the new capacity would disappear from the port map.
      const highest = await prisma.customer.aggregate({ where: { tenantId: user.tenantId, odpId: id }, _max: { odpPort: true } });
      const inUse = highest._max.odpPort ?? 0;
      if (inUse > (capacity ? parseInt(capacity) : 8)) {
        return NextResponse.json({ success: false, error: `Port ${inUse} masih dipakai pelanggan. Pindahkan dulu, atau isi kapasitas minimal ${inUse}.` }, { status: 400 });
      }

      const updated = await prisma.odp.update({
        where: { id, tenantId: user.tenantId },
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

      // Only this ISP's own records (an id from another ISP used to work).
      if (!(await prisma.odp.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: 'ODP tidak ditemukan.' }, { status: 404 });
      }
      const where = { odpId: id, tenantId: user.tenantId };
      const [, , deleted] = await prisma.$transaction([
        // A port number means nothing without its ODP.
        prisma.customer.updateMany({ where, data: { odpId: null, odpPort: null, attenuation: null } }),
        prisma.customerRegistration.updateMany({ where: { ...where, status: 'pending' }, data: { odpId: null, odpPort: null } }),
        prisma.odp.delete({ where: { id, tenantId: user.tenantId } }),
      ]);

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
  } catch (error) {
    console.error('Error modifying ODP:', error);
    return serverError(error, 'api/network/odp', 'Gagal memproses data ODP.');
  }
}
