import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user) return unauthorized();

    const { searchParams } = new URL(request.url);
    const staffId = searchParams.get('staffId') || undefined;

    const attendances = await prisma.attendance.findMany({
      where: {
        tenantId: user.tenantId,
        staffId: staffId ? staffId : undefined,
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
  } catch (error: any) {
    console.error('Error fetching attendances:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat absensi.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user) return unauthorized();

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
        detail: `Absen ${statusText}: ${address || 'Lokasi GPS terpeta'}` + 
                (lat && lng ? ` (${lat}, ${lng})` : ''),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Sukses mencatat absensi ${statusText}.`,
      attendance,
    });
  } catch (error: any) {
    console.error('Error recording attendance:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal menyimpan absensi.' },
      { status: 500 }
    );
  }
}
