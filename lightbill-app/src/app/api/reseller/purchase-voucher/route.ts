import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireReseller } from '@/lib/auth';
import { getRouterClient } from '@/lib/mikrotik';
import { randomVoucherString, uniqueVoucherCodes, validateVoucherOptions, VoucherSpaceError } from '@/lib/voucher-codes';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';

class InsufficientBalanceError extends Error {}


export async function GET(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json({ success: false, error: 'Data Mitra tidak ditemukan.' }, { status: 404 });
    }

    // Fetch purchased batches for this reseller
    const batches = await prisma.voucherBatch.findMany({
      where: {
        tenantId: mitra.tenantId,
        mitraId: mitra.id
      },
      include: {
        package: true,
        router: { select: { id: true, name: true } },
        _count: { select: { vouchers: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Fetch packages of type hotspot
    const hotspotPackages = await prisma.package.findMany({
      where: {
        tenantId: mitra.tenantId,
        type: 'hotspot',
        isActive: true
      }
    });

    // Fetch routers
    // Names only: router rows hold device passwords and RADIUS/sync secrets.
    const routers = await prisma.router.findMany({
      where: { tenantId: mitra.tenantId },
      select: { id: true, name: true }
    });

    return NextResponse.json({
      success: true,
      batches,
      hotspotPackages,
      routers
    });
  } catch (error) {
    console.error('[Reseller Batches GET Error]', error);
    return serverError(error, 'api/reseller/purchase-voucher', 'Gagal memuat data voucher.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id }
    });

    if (!mitra) {
      return NextResponse.json(
        { success: false, error: 'Data Mitra tidak ditemukan.' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const {
      routerId,
      packageId,
      name,
      qty: rawQty,
      userMode = 'vc', // 'vc' (voucher / user=pass) or 'up' (user & pass)
      userLength: rawUserLength,
      prefix: rawPrefix,
      charType: rawCharType,
      comment = ''
    } = body;

    const voucherOpts = validateVoucherOptions(
      { qty: rawQty, userLength: rawUserLength, prefix: rawPrefix, charType: rawCharType },
      500
    );
    if (!voucherOpts.ok) {
      return NextResponse.json({ success: false, error: voucherOpts.error }, { status: 400 });
    }
    const { qty, userLength, charType } = voucherOpts.value;

    if (!routerId || !packageId || !name) {
      return NextResponse.json(
        { success: false, error: 'Data input tidak lengkap.' },
        { status: 400 }
      );
    }

    // Fetch Router and Package
    const [router, pkg] = await Promise.all([
      prisma.router.findUnique({ where: { id: routerId } }),
      prisma.package.findUnique({ where: { id: packageId } })
    ]);

    if (!router || router.tenantId !== mitra.tenantId) {
      return NextResponse.json({ success: false, error: 'Router tidak ditemukan.' }, { status: 404 });
    }

    if (!pkg || pkg.tenantId !== mitra.tenantId || pkg.type !== 'hotspot' || !pkg.isActive) {
      return NextResponse.json({ success: false, error: 'Paket Hotspot tidak valid.' }, { status: 404 });
    }

    // Calculate Pricing & Balances
    const totalPrice = pkg.price * qty;
    const discount = totalPrice * mitra.commissionRate;
    const netPrice = Math.round(totalPrice - discount);

    if (mitra.balance < netPrice) {
      return NextResponse.json(
        { 
          success: false, 
          error: `Saldo tidak mencukupi. Saldo saat ini: Rp ${mitra.balance.toLocaleString('id-ID')}, Dibutuhkan: Rp ${netPrice.toLocaleString('id-ID')}` 
        },
        { status: 400 }
      );
    }

    const profileName = pkg.profileName || 'default';
    const isMacLocked = pkg.macLock ?? false;

    const codes = await uniqueVoucherCodes(mitra.tenantId, voucherOpts.value);

    // 1. Transaction: debit the balance first with a conditional update so
    // concurrent purchases cannot overdraw it, then write the batch.
    let result: { batchId: string; vouchers: { username: string; password: string }[] };
    try {
    result = await prisma.$transaction(async (tx) => {
      const debit = await tx.mitra.updateMany({
        where: { id: mitra.id, balance: { gte: netPrice } },
        data: { balance: { decrement: netPrice } }
      });
      if (debit.count !== 1) throw new InsufficientBalanceError();

      // A. Create batch
      const batch = await tx.voucherBatch.create({
        data: {
          tenantId: mitra.tenantId,
          routerId,
          packageId,
          name,
          profileName,
          price: pkg.price,
          qty,
          comment: comment || 'Pembelian oleh Reseller',
          mitraId: mitra.id
        }
      });

      // B. Generate unique vouchers list
      const vouchersData = [];
      for (const username of codes) {
        const password = userMode === 'vc' ? username : randomVoucherString(userLength, charType);
        vouchersData.push({
          tenantId: mitra.tenantId,
          batchId: batch.id,
          username,
          password,
          status: 'active'
        });
      }

      // C. Batch insert vouchers to DB
      await tx.voucher.createMany({
        data: vouchersData
      });

      // E. Add Mitra transaction history
      await tx.mitraTransaction.create({
        data: {
          tenantId: mitra.tenantId,
          mitraId: mitra.id,
          type: 'purchase',
          amount: -netPrice,
          description: `Pembelian batch voucher: ${name} (${qty} pcs)`
        }
      });

      // F. Activity log
      await tx.activityLog.create({
        data: {
          tenantId: mitra.tenantId,
          staffId: user.id,
          action: 'reseller_purchase_voucher',
          detail: `Mitra ${mitra.name} membeli batch voucher: ${name} (${qty} pcs)`
        }
      });

      return {
        batchId: batch.id,
        vouchers: vouchersData
      };
    });
    } catch (err) {
      if (err instanceof InsufficientBalanceError) {
        return NextResponse.json({ success: false, error: 'Saldo tidak mencukupi.' }, { status: 400 });
      }
      throw err;
    }

    // 2. Push to MikroTik Hotspot (outside transaction)
    let onRouter = 0;
    try {
      const client = getRouterClient(router);
      const userComment = isMacLocked
        ? (comment ? `macLock: true, ${comment}` : 'macLock: true')
        : (comment || `Reseller: ${mitra.name}`);

      for (const v of result.vouchers) {
        const created = await client.createHotspotUser({
          name: v.username,
          password: v.password,
          profile: profileName,
          comment: userComment,
          // Same limit as vouchers sold online; without it they never run out
          limitUptime: pkg.validDays ? `${pkg.validDays}d` : undefined
        });
        if (created) onRouter++;
      }

    } catch (err) {
      console.warn(`[Reseller Purchase MikroTik Error] Gagal push user ke MikroTik: ${errorMessage(err)}`);
    }

    return NextResponse.json({
      success: true,
      message: `Sukses membeli ${qty} voucher hotspot. Saldo terpotong: Rp ${netPrice.toLocaleString('id-ID')}${router.authMode !== 'radius' && onRouter < qty ? `. PERHATIAN: ${qty - onRouter} voucher belum masuk ke router dan belum bisa dipakai. Hubungi admin.` : ''}`,
      batchId: result.batchId
    });

  } catch (error) {
    if (error instanceof VoucherSpaceError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('[Reseller Purchase Voucher Error]', error);
    return serverError(error, 'api/reseller/purchase-voucher', 'Gagal memproses pembelian voucher.');
  }
}
