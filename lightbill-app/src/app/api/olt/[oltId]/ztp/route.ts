import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { OltInputError, validateZtpProfileInput } from '@/lib/olt/validate';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.VIEW_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  
  // Verify OLT belongs to tenant
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });
  if (!olt) {
    return NextResponse.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }

  const [profiles, routers, packages] = await Promise.all([
    prisma.oltZtpProfile.findMany({
      where: { oltId, tenantId: user.tenantId },
      include: {
        router: { select: { id: true, name: true } },
        package: { select: { id: true, name: true, profileName: true } },
      },
    }),
    prisma.router.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, name: true },
    }),
    prisma.package.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      select: { id: true, name: true, profileName: true },
    }),
  ]);

  return NextResponse.json({
    success: true,
    profiles,
    routers,
    packages,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  
  // Verify OLT belongs to tenant
  const olt = await prisma.oltDevice.findUnique({
    where: { id: oltId, tenantId: user.tenantId },
  });
  if (!olt) {
    return NextResponse.json({ error: 'OLT tidak ditemukan.' }, { status: 404 });
  }

  const body = await req.json();
  const {
    id,
    ponPort,
    routerId,
    packageId,
    vlanId,
    lineProfile,
    srvProfile,
    omciMode,
    enableHotspot,
    hotspotVlanId,
    hotspotSsid,
    isEnabled,
  } = body;

  if (!ponPort || !routerId || !packageId || !vlanId) {
    return NextResponse.json({ error: 'Parameter wajib belum lengkap.' }, { status: 400 });
  }
  try {
    validateZtpProfileInput(body);
  } catch (err) {
    if (err instanceof OltInputError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  // The router and package must be this ISP's own: ZTP creates PPPoE accounts
  // on that router and customers on that package.
  const [router, pkg] = await Promise.all([
    prisma.router.findFirst({ where: { id: routerId, tenantId: user.tenantId }, select: { id: true } }),
    prisma.package.findFirst({ where: { id: packageId, tenantId: user.tenantId }, select: { id: true } }),
  ]);
  if (!router || !pkg) {
    return NextResponse.json({ error: 'Router atau paket tidak ditemukan.' }, { status: 400 });
  }

  if (id) {
    if (!(await prisma.oltZtpProfile.findFirst({ where: { id, oltId, tenantId: user.tenantId }, select: { id: true } }))) {
      return NextResponse.json({ error: 'Profil ZTP tidak ditemukan.' }, { status: 404 });
    }
    if (await prisma.oltZtpProfile.findFirst({ where: { oltId, ponPort, id: { not: id } }, select: { id: true } })) {
      return NextResponse.json({ error: 'PON port ini sudah punya profil ZTP.' }, { status: 409 });
    }
  }

  let profile;
  if (id) {
    profile = await prisma.oltZtpProfile.update({
      where: { id, tenantId: user.tenantId },
      data: {
        ponPort,
        routerId,
        packageId,
        vlanId: parseInt(vlanId),
        lineProfile: lineProfile || 'ZTP-LINE',
        srvProfile: srvProfile || 'ZTP-SRV',
        omciMode: omciMode || 'router',
        enableHotspot: !!enableHotspot,
        hotspotVlanId: hotspotVlanId ? parseInt(hotspotVlanId) : null,
        hotspotSsid: hotspotSsid || null,
        isEnabled: isEnabled !== undefined ? !!isEnabled : true,
      },
    });
  } else {
    // Check if there is an existing ZTP Profile for this OLT on this PON Port
    const existing = await prisma.oltZtpProfile.findFirst({
      where: { oltId, ponPort, tenantId: user.tenantId },
    });
    
    if (existing) {
      profile = await prisma.oltZtpProfile.update({
        where: { id: existing.id },
        data: {
          routerId,
          packageId,
          vlanId: parseInt(vlanId),
          lineProfile: lineProfile || 'ZTP-LINE',
          srvProfile: srvProfile || 'ZTP-SRV',
          omciMode: omciMode || 'router',
          enableHotspot: !!enableHotspot,
          hotspotVlanId: hotspotVlanId ? parseInt(hotspotVlanId) : null,
          hotspotSsid: hotspotSsid || null,
          isEnabled: isEnabled !== undefined ? !!isEnabled : true,
        },
      });
    } else {
      profile = await prisma.oltZtpProfile.create({
        data: {
          tenantId: user.tenantId,
          oltId,
          ponPort,
          routerId,
          packageId,
          vlanId: parseInt(vlanId),
          lineProfile: lineProfile || 'ZTP-LINE',
          srvProfile: srvProfile || 'ZTP-SRV',
          omciMode: omciMode || 'router',
          enableHotspot: !!enableHotspot,
          hotspotVlanId: hotspotVlanId ? parseInt(hotspotVlanId) : null,
          hotspotSsid: hotspotSsid || null,
          isEnabled: isEnabled !== undefined ? !!isEnabled : true,
        },
      });
    }
  }

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'olt_ztp_profile_save',
      detail: `Menyimpan profil ZTP OLT ${olt.name} PON ${ponPort}`,
    },
  });

  return NextResponse.json({ success: true, profile });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ oltId: string }> }
) {
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { oltId } = await params;
  const { searchParams } = new URL(req.url);
  const profileId = searchParams.get('profileId');

  if (!profileId) {
    return NextResponse.json({ error: 'ID profil wajib diisi.' }, { status: 400 });
  }

  const profile = await prisma.oltZtpProfile.findFirst({
    where: { id: profileId, oltId, tenantId: user.tenantId },
  });

  if (!profile) {
    return NextResponse.json({ error: 'Profil ZTP tidak ditemukan.' }, { status: 404 });
  }

  await prisma.oltZtpProfile.delete({
    where: { id: profileId },
  });

  await prisma.activityLog.create({
    data: {
      tenantId: user.tenantId,
      staffId: user.id,
      action: 'olt_ztp_profile_delete',
      detail: `Menghapus profil ZTP PON ${profile.ponPort}`,
    },
  });

  return NextResponse.json({ success: true });
}
