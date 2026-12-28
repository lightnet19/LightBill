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
    const mitra = mitraId ? await prisma.mitra.findFirst({ where: { id: mitraId, tenantId } }) : null;
    if (mitraId && !mitra) {
      return NextResponse.json({ success: false, error: 'Mitra tidak ditemukan.' }, { status: 404 });
    }
    // A negative price would add to the mitra's balance instead of charging it.
    const unitPrice = Number(price || 0);
    if (!Number.isInteger(unitPrice) || unitPrice < 0) {
      return NextResponse.json({ success: false, error: 'Harga voucher tidak valid.' }, { status: 400 });
    }
    const codes = await uniqueVoucherCodes(tenantId, voucherOpts.value);

    const isMacLocked = pkg?.macLock ?? false;

    // What the mitra pays: the batch price less their commission.
    const netPrice = mitra ? Math.max(0, Math.round(unitPrice * qty * (1 - mitra.commissionRate))) : 0;

    // 1. Charge the mitra and write the batch together. The conditional debit
    // keeps simultaneous batches from overdrawing the balance.
    const vouchersData: { tenantId: string; batchId: string; username: string; password: string; status: string }[] = [];
    const batch = await prisma.$transaction(async (tx) => {
      if (mitra && netPrice > 0) {
        const debit = await tx.mitra.updateMany({
          where: { id: mitra.id, balance: { gte: netPrice } },
          data: { balance: { decrement: netPrice } },
        });
        if (debit.count !== 1) return null;
      }
      const created = await tx.voucherBatch.create({
        data: {
          tenantId,
          routerId,
          packageId: packageId || null,
          name,
          profileName,
          price: unitPrice,
          qty,
          comment,
          mitraId: mitra?.id ?? null,
        },
      });
      for (const username of codes) {
        const password = userMode === 'vc' ? username : randomVoucherString(userLength, charType);
        vouchersData.push({ tenantId, batchId: created.id, username, password, status: 'active' });
      }
      await tx.voucher.createMany({ data: vouchersData });
      if (mitra) {
        await tx.mitraTransaction.create({
          data: {
            tenantId,
            mitraId: mitra.id,
            type: 'purchase',
            amount: -netPrice,
            description: `Pembelian voucher batch: ${name} (${qty} lbr)`,
          },
        });
      }
      return created;
    });
    if (!batch) {
      const now = await prisma.mitra.findUnique({ where: { id: mitra!.id }, select: { balance: true } });
      return NextResponse.json({
        success: false,
        error: `Saldo ${mitra!.name} tidak mencukupi. Saldo saat ini: Rp ${(now?.balance ?? 0).toLocaleString('id-ID')}, dibutuhkan: Rp ${netPrice.toLocaleString('id-ID')}. Tambah deposit mitra terlebih dahulu.`,
      }, { status: 400 });
    }

    // 2. Provision vouchers to MikroTik Hotspot Users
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

    // 3. Create ActivityLog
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
