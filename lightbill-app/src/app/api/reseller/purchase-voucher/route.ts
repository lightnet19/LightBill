import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { getRouterClient } from '@/lib/mikrotik';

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
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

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
        router: true,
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
    const routers = await prisma.router.findMany({
      where: { tenantId: mitra.tenantId }
    });

    return NextResponse.json({
      success: true,
      batches,
      hotspotPackages,
      routers
    });
  } catch (error: any) {
    console.error('[Reseller Batches GET Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat data voucher.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json(
        { success: false, error: 'Akses ditolak. Peran Anda bukan reseller.' },
        { status: 403 }
      );
    }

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
      qty,
      userMode = 'vc', // 'vc' (voucher / user=pass) or 'up' (user & pass)
      userLength = 6,
      prefix = '',
      charType = 'mix',
      comment = ''
    } = body;

    if (!routerId || !packageId || !name || !qty || qty <= 0) {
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

    if (!pkg || pkg.tenantId !== mitra.tenantId || pkg.type !== 'hotspot') {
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

    // 1. Transaction to write records and deduct balance
    const result = await prisma.$transaction(async (tx: any) => {
      // A. Create batch
      const batch = await tx.voucherBatch.create({
        data: {
          tenantId: mitra.tenantId,
          routerId,
          packageId,
          name,
          profileName,
          price: pkg.price,
          qty: parseInt(qty),
          comment: comment || 'Pembelian oleh Reseller',
          mitraId: mitra.id
        }
      });

      // B. Generate unique vouchers list
      const vouchersData = [];
      const generatedUsernames = new Set<string>();

      for (let i = 0; i < qty; i++) {
        let username = '';
        let password = '';
        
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

      // D. Deduct balance from Mitra
      await tx.mitra.update({
        where: { id: mitra.id },
        data: { balance: { decrement: netPrice } }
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

    // 2. Push to MikroTik Hotspot (outside transaction)
    try {
      const client = getRouterClient(router);
      const userComment = isMacLocked
        ? (comment ? `macLock: true, ${comment}` : 'macLock: true')
        : (comment || `Reseller: ${mitra.name}`);

      for (const v of result.vouchers) {
        await client.createHotspotUser({
          name: v.username,
          password: v.password,
          profile: profileName,
          comment: userComment
        });
      }

    } catch (err: any) {
      console.warn(`[Reseller Purchase MikroTik Error] Gagal push user ke MikroTik: ${err.message}`);
    }

    return NextResponse.json({
      success: true,
      message: `Sukses membeli ${qty} voucher hotspot. Saldo terpotong: Rp ${netPrice.toLocaleString('id-ID')}`,
      batchId: result.batchId
    });

  } catch (error: any) {
    console.error('[Reseller Purchase Voucher Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses pembelian voucher.' },
      { status: 500 }
    );
  }
}
