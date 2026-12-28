import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

const MAX_VOUCHER_QTY = 1000;
import { getRouterClient, parseDataQuota } from '@/lib/mikrotik';
import { randomVoucherString, uniqueVoucherCodes, validateVoucherOptions, VoucherSpaceError } from '@/lib/voucher-codes';
import { serverError } from '@/lib/http';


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
  } catch (error) {
    console.error('Error fetching hotspot data:', error);
    return serverError(error, 'api/hotspot', 'Gagal memuat data hotspot.');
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
      qty: rawQty,
      userMode = 'vc', // 'vc' (voucher / user=pass) or 'up' (user & pass)
      userLength: rawUserLength,
      prefix: rawPrefix,
      charType: rawCharType,
      timeLimit = '',
      dataLimit = '',
      comment = '',
      mitraId,
    } = body;

    const voucherOpts = validateVoucherOptions(
      { qty: rawQty, userLength: rawUserLength, prefix: rawPrefix, charType: rawCharType },
      MAX_VOUCHER_QTY
    );
    if (!voucherOpts.ok) {
      return NextResponse.json({ success: false, error: voucherOpts.error }, { status: 400 });
    }
    const { qty, userLength, charType } = voucherOpts.value;
    const limitBytesTotal = parseDataQuota(dataLimit);
    if (limitBytesTotal === null) {
      return NextResponse.json(
        { success: false, error: 'Kuota data tidak valid. Contoh: 500MB, 2GB, atau kosongkan untuk tanpa batas.' },
        { status: 400 }
      );
    }

    if (!routerId || !name || !profileName) {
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

    if (packageId && !pkg) {
      return NextResponse.json({ success: false, error: 'Paket tidak ditemukan.' }, { status: 404 });
    }
    if (mitraId && !(await prisma.mitra.findFirst({ where: { id: mitraId, tenantId }, select: { id: true } }))) {
      return NextResponse.json({ success: false, error: 'Mitra tidak ditemukan.' }, { status: 404 });
    }
    // A negative price would add to the mitra's balance instead of charging it.
    const unitPrice = Number(price || 0);
    if (!Number.isInteger(unitPrice) || unitPrice < 0) {
      return NextResponse.json({ success: false, error: 'Harga voucher tidak valid.' }, { status: 400 });
    }
    const codes = await uniqueVoucherCodes(tenantId, voucherOpts.value);

    const isMacLocked = pkg?.macLock ?? false;

    // 1. Create the VoucherBatch in db
    const batch = await prisma.voucherBatch.create({
      data: {
        tenantId,
        routerId,
        packageId: packageId || null,
        name,
        profileName,
        price: unitPrice,
        qty,
        comment,
        mitraId: mitraId || null,
      },
    });

    // 2. Generate the unique vouchers list
    const vouchersData = [];
    for (const username of codes) {
      const password = userMode === 'vc' ? username : randomVoucherString(userLength, charType);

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
    let onRouter = 0;
    try {
      const client = getRouterClient(router);
      const userComment = isMacLocked
        ? (comment ? `macLock: true, ${comment}` : 'macLock: true')
        : (comment || undefined);

      for (const v of vouchersData) {
        const created = await client.createHotspotUser({
          name: v.username,
          password: v.password,
          profile: profileName,
          comment: userComment,
          limitUptime: timeLimit || undefined,
          limitBytesTotal,
        });
        if (created) onRouter++;
      }
    } catch (err) {
      console.error('⚠️ [MikroTik] Gagal push hotspot users ke router:', err);
    }

    // 4. If a Mitra is associated, deduct their balance if applicable, or just log
    if (mitraId) {
      const totalPrice = unitPrice * qty;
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
      message: `Sukses membuat ${qty} voucher untuk batch "${name}".${router.authMode !== 'radius' && onRouter < qty ? ` PERHATIAN: ${qty - onRouter} voucher gagal dibuat di router dan belum bisa dipakai.` : ''}`,
      batchId: batch.id,
    });
  } catch (error) {
    if (error instanceof VoucherSpaceError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('Error generating vouchers:', error);
    return serverError(error, 'api/hotspot', 'Gagal memproses pembuatan voucher.');
  }
}
