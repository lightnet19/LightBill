import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { endOfZonedDay, startOfZonedDay, zonedParts } from '@/lib/time';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.RECORD_ATTENDANCE);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    // Staff without VIEW_ALL_ATTENDANCE only see their own attendance.
    const staffId = can(user, Action.VIEW_ALL_ATTENDANCE)
      ? searchParams.get('staffId') || undefined
      : user.id;

    // One calendar day in the ISP's timezone, today unless asked otherwise.
    const asked = /^(\d{4})-(\d{2})-(\d{2})$/.exec(searchParams.get('date') ?? '');
    const day = asked ? { year: Number(asked[1]), month: Number(asked[2]), day: Number(asked[3]) } : zonedParts(new Date(), user.timezone);

    const attendances = await prisma.attendance.findMany({
      where: {
        tenantId: user.tenantId,
        staffId: staffId ? staffId : undefined,
        createdAt: { gte: startOfZonedDay(day, user.timezone), lte: endOfZonedDay(day, user.timezone) },
      },
      include: {
        staff: {
          select: { id: true, name: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({
      success: true,
      attendances,
    });
  } catch (error) {
    console.error('Error fetching attendances:', error);
    return serverError(error, 'api/attendance', 'Gagal memuat absensi.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.RECORD_ATTENDANCE);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { type, lat, lng, address } = body;

    if (!type || !['in', 'out'].includes(type)) {
      return NextResponse.json(
        { success: false, error: 'Tipe absensi (in/out) tidak valid.' },
        { status: 400 }
      );
    }

    const attendance = await prisma.attendance.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        type,
        lat: lat ? parseFloat(lat) : null,
        lng: lng ? parseFloat(lng) : null,
        address: address || null,
      },
    });

    const statusText = type === 'in' ? 'Masuk Kerja' : 'Pulang Kerja';

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: `attendance_${type}`,
        detail: `Absen ${statusText}: ${address || 'tanpa lokasi'}` + 
                (lat && lng ? ` (${lat}, ${lng})` : ''),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Sukses mencatat absensi ${statusText}.`,
      attendance,
    });
  } catch (error) {
    console.error('Error recording attendance:', error);
    return serverError(error, 'api/attendance', 'Gagal menyimpan absensi.');
  }
}
