import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

const MAX_VOUCHER_QTY = 1000;
import { getRouterClient } from '@/lib/mikrotik';

// Helper to generate random string
function generateRandomString(length: number, type: string): string {
  const charsMap: Record<string, string> = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    upplow: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
    num: '1234567890',
    mix: '23456789abcdefghijkmnpqrstuvwxyz', // avoided ambiguous chars o, 0, l, 1, I
    mix1: '23456789ABCDEFGHJKLMNPQRSTUVWXYZ',
    mix2: '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ',
  };

  const chars = charsMap[type] || charsMap['mix'];
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_HOTSPOT);
    if (!guard.ok) return guard.response;
    const tenantId = guard.user.tenantId;

    // Fetch batches, packages of type hotspot, routers, and mitras
    const [batches, hotspotPackages, routers, mitras] = await Promise.all([
      prisma.voucherBatch.findMany({
        where: { tenantId },
        include: {
          package: true,
          mitra: true,
          router: { select: { id: true, name: true } },
          _count: { select: { vouchers: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.package.findMany({
        where: { tenantId, type: 'hotspot', isActive: true },
      }),
      prisma.router.findMany({
        where: { tenantId },
        select: { id: true, name: true },
      }),
      prisma.mitra.findMany({
        where: { tenantId },
        orderBy: { name: 'asc' },
      }),
    ]);

    return NextResponse.json({
      success: true,
      batches,
      hotspotPackages,
      routers,
      mitras,
    });
  } catch (error: any) {
    console.error('Error fetching hotspot data:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat data hotspot.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_HOTSPOT);
    if (!guard.ok) return guard.response;
    const tenantId = guard.user.tenantId;

    const body = await request.json();
    const {
      routerId,
      packageId,
      name,
      profileName,
      price,
      qty,
      userMode = 'vc', // 'vc' (voucher / user=pass) or 'up' (user & pass)
      userLength = 6,
      prefix = '',
      charType = 'mix',
      timeLimit = '',
      dataLimit = '',
      comment = '',
      mitraId,
    } = body;

    if (!routerId || !name || !profileName || !Number.isInteger(Number(qty)) || Number(qty) <= 0 || Number(qty) > MAX_VOUCHER_QTY) {
      return NextResponse.json(
        { success: false, error: 'Data input tidak lengkap.' },
        { status: 400 }
      );
    }

    const [router, pkg] = await Promise.all([
      prisma.router.findFirst({ where: { id: routerId, tenantId } }),
      packageId ? prisma.package.findFirst({ where: { id: packageId, tenantId } }) : null,
    ]);

    if (!router) {
      return NextResponse.json(
        { success: false, error: 'Router tidak ditemukan.' },
        { status: 404 }
      );
    }

    const isMacLocked = pkg?.macLock ?? false;

    // 1. Create the VoucherBatch in db
    const batch = await prisma.voucherBatch.create({
      data: {
        tenantId,
        routerId,
        packageId: packageId || null,
        name,
        profileName,
        price: parseInt(price) || 0,
        qty: parseInt(qty),
        comment,
        mitraId: mitraId || null,
      },
    });

    // 2. Generate the unique vouchers list
    const vouchersData = [];
    const generatedUsernames = new Set<string>();

    for (let i = 0; i < qty; i++) {
      let username = '';
      let password = '';
      
      // Ensure unique username
      do {
        const randPart = generateRandomString(userLength, charType);
        username = `${prefix}${randPart}`;
      } while (generatedUsernames.has(username));
      
      generatedUsernames.add(username);

      if (userMode === 'vc') {
        password = username;
      } else {
        password = generateRandomString(userLength, charType);
      }

      vouchersData.push({
        tenantId,
        batchId: batch.id,
        username,
        password,
        status: 'active',
      });
    }

    // 3. Batch insert vouchers to DB
    await prisma.voucher.createMany({
      data: vouchersData,
    });

    // 3.5 Provision vouchers to MikroTik Hotspot Users
    try {
      const client = getRouterClient(router);
      const userComment = isMacLocked
        ? (comment ? `macLock: true, ${comment}` : 'macLock: true')
        : (comment || undefined);

      for (const v of vouchersData) {
        await client.createHotspotUser({
          name: v.username,
          password: v.password,
          profile: profileName,
          comment: userComment,
          limitUptime: timeLimit || undefined,
        });
      }
    } catch (err: any) {
      console.error('⚠️ [MikroTik] Gagal push hotspot users ke router:', err);
    }

    // 4. If a Mitra is associated, deduct their balance if applicable, or just log
    if (mitraId) {
      const totalPrice = (parseInt(price) || 0) * qty;
      const mitra = await prisma.mitra.findFirst({ where: { id: mitraId, tenantId } });
      
      if (mitra) {
        // Calculate commission / discount
        const discount = totalPrice * mitra.commissionRate;
        const netPrice = Math.max(0, totalPrice - discount);

        await prisma.mitra.update({
          where: { id: mitraId },
          data: { balance: { decrement: Math.round(netPrice) } },
        });

        // Add transaction history for the Mitra
        await prisma.mitraTransaction.create({
          data: {
            tenantId,
            mitraId,
            type: 'purchase',
            amount: -Math.round(netPrice),
            description: `Pembelian voucher batch: ${name} (${qty} lbr)`,
          },
        });
      }
    }

    // 5. Create ActivityLog
    await prisma.activityLog.create({
      data: {
        tenantId,
        staffId: guard.user.id,
        action: 'generate_vouchers',
        detail: `Generate ${qty} voucher hotspot untuk batch: ${name} (Profile: ${profileName})`,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Sukses membuat ${qty} voucher untuk batch "${name}".`,
      batchId: batch.id,
    });
  } catch (error: any) {
    console.error('Error generating vouchers:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses pembuatan voucher.' },
      { status: 500 }
    );
  }
}
