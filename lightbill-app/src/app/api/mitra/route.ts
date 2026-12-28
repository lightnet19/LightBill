import { hashSync } from 'bcryptjs';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { generatePppoePassword } from '@/lib/pppoe-generator';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

const MAX_DEPOSIT = 100_000_000;

/** A partner's transfer report (api/reseller/deposit): Rp 0 until staff answer it. */
const pendingDeposit = { type: 'deposit', amount: 0, description: { startsWith: '[PENDING]' } };

/** The reported amount. The route writes it first, before any text typed by the partner. */
function requestedAmount(description: string | null): number | null {
  const m = /^\[PENDING\] Konfirmasi Rp ([\d.]+) via /.exec(description ?? '');
  const n = m ? Number(m[1].replaceAll('.', '')) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_MITRA);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const tenantId = user.tenantId;

    const mitras = await prisma.mitra.findMany({
      where: { tenantId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        _count: { select: { batches: true } },
      },
      orderBy: { name: 'asc' },
    });

    // Transfers reported by partners that nobody has answered yet
    const requests = await prisma.mitraTransaction.findMany({
      where: { tenantId, ...pendingDeposit },
      orderBy: { createdAt: 'asc' },
      include: { mitra: { select: { name: true } } },
    });

    return NextResponse.json({
      success: true,
      mitras,
      depositRequests: requests.map((r) => ({
        id: r.id, mitraName: r.mitra.name, amount: requestedAmount(r.description), description: r.description, createdAt: r.createdAt,
      })),
    });
  } catch (error) {
    console.error('Error fetching mitras:', error);
    return serverError(error, 'api/mitra', 'Gagal memuat data mitra.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_MITRA);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const tenantId = user.tenantId;

    const body = await request.json();
    const {
      action = 'create', // create, deposit, edit
      id,
      name,
      phone,
      address,
      commissionRate = 0.10,
      area,
      amount = 0,
      description = '',
    } = body;

    if (action === 'create') {
      if (!name) {
        return NextResponse.json(
          { success: false, error: 'Nama mitra harus diisi.' },
          { status: 400 }
        );
      }

      let { username, password } = body;

      // Auto-create or generate username and password if not provided
      if (!username) {
        username = `reseller_${String(phone || name).replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
      }
      username = String(username).trim().toLowerCase(); // as the login expects
      // Never a guessable default (it used to be the phone number or
      // "reseller123"): generate one and show it once to the admin.
      let generatedPassword: string | null = null;
      if (!password) {
        password = generatePppoePassword(12);
        generatedPassword = password;
      } else if (typeof password !== 'string' || password.length < 8) {
        return NextResponse.json({ success: false, error: 'Password login mitra minimal 8 karakter.' }, { status: 400 });
      }
      const rate = parseCommissionRate(commissionRate);
      if (rate === null) {
        return NextResponse.json({ success: false, error: 'Komisi harus antara 0% dan 100%.' }, { status: 400 });
      }

      // Check if username already exists for this tenant
      const existingStaff = await prisma.staff.findFirst({
        where: { tenantId, username }
      });
      if (existingStaff) {
        // Append a random number to resolve conflict
        username = `${username}_${Math.floor(100 + Math.random() * 900)}`;
      }

      const passwordHash = hashSync(password, 10);
      // Auto-generate a unique slug for referral
      let slug = String(body.slug || name).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'mitra';
      const existingMitraSlug = await prisma.mitra.findFirst({
        where: { slug }
      });
      if (existingMitraSlug) {
        slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
      }

      // Together, so a refused partner leaves no login account behind.
      const mitra = await prisma.$transaction(async (tx) => {
        const staff = await tx.staff.create({ data: { tenantId, name, username, passwordHash, role: 'reseller' } });
        return tx.mitra.create({
          data: { tenantId, name, phone, address, commissionRate: rate, area, balance: 0, staffId: staff.id, slug },
        });
      });

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'create_mitra',
          detail: `Menambahkan mitra baru: ${name} (Username: ${username || 'tanpa akun login'}, Area: ${area || '-'})`,
        },
      });

      return NextResponse.json({
        success: true,
        message: generatedPassword
          ? `Sukses menambahkan mitra baru "${name}". Login portal: ${username} / ${generatedPassword} (catat sekarang, tidak ditampilkan lagi).`
          : `Sukses menambahkan mitra baru "${name}".`,
        mitra,
        username,
        ...(generatedPassword ? { generatedPassword } : {}),
      });
    }

    if (action === 'deposit') {
      const depAmount = Number(amount);
      if (!id || !Number.isInteger(depAmount) || depAmount <= 0 || depAmount > MAX_DEPOSIT) {
        return NextResponse.json(
          { success: false, error: 'Data deposit tidak valid.' },
          { status: 400 }
        );
      }

      const target = await prisma.mitra.findFirst({ where: { id, tenantId } });
      if (!target) {
        return NextResponse.json(
          { success: false, error: 'Mitra tidak ditemukan.' },
          { status: 404 }
        );
      }

      // Balance and ledger entry change together or not at all.
      const [mitra] = await prisma.$transaction([
        prisma.mitra.update({ where: { id: target.id }, data: { balance: { increment: depAmount } } }),
        prisma.mitraTransaction.create({
          data: { tenantId, mitraId: id, type: 'deposit', amount: depAmount, description: description || 'Top Up / Deposit Saldo' },
        }),
      ]);

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'mitra_deposit',
          detail: `Top Up saldo mitra ${mitra.name}: Rp ${depAmount.toLocaleString('id-ID')}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses menambahkan saldo deposit Rp ${depAmount.toLocaleString('id-ID')} ke mitra "${mitra.name}".`,
        mitra,
      });
    }

    if (action === 'approve_deposit' || action === 'reject_deposit') {
      const approve = action === 'approve_deposit';
      const report = await prisma.mitraTransaction.findFirst({
        where: { id: String(id ?? ''), tenantId, ...pendingDeposit },
        include: { mitra: { select: { name: true } } },
      });
      if (!report) {
        return NextResponse.json({ success: false, error: 'Konfirmasi deposit tidak ditemukan atau sudah diproses.' }, { status: 404 });
      }
      const reported = requestedAmount(report.description);
      if (approve && (reported === null || reported > MAX_DEPOSIT)) {
        return NextResponse.json({ success: false, error: 'Nominal konfirmasi tidak valid. Tolak, lalu isi saldo lewat Top Up.' }, { status: 400 });
      }
      const credit = approve ? reported! : 0;
      const note = report.description!.replace('[PENDING]', approve ? '[DISETUJUI]' : '[DITOLAK]');
      // The conditional update lets only one of two simultaneous clicks through.
      const done = await prisma.$transaction(async (tx) => {
        const claimed = await tx.mitraTransaction.updateMany({
          where: { id: report.id, ...pendingDeposit },
          data: { amount: credit, description: note },
        });
        if (claimed.count !== 1) return false;
        if (credit > 0) await tx.mitra.update({ where: { id: report.mitraId }, data: { balance: { increment: credit } } });
        await tx.activityLog.create({
          data: { tenantId, staffId: user.id, action: `mitra_deposit_${approve ? 'approve' : 'reject'}`, detail: `${report.mitra.name}: ${note}` },
        });
        return true;
      });
      if (!done) return NextResponse.json({ success: false, error: 'Konfirmasi deposit sudah diproses.' }, { status: 409 });
      return NextResponse.json({
        success: true,
        message: approve
          ? `Deposit Rp ${credit.toLocaleString('id-ID')} masuk ke saldo ${report.mitra.name}.`
          : `Konfirmasi deposit ${report.mitra.name} ditolak.`,
      });
    }

    if (action === 'edit') {
      if (!id || !name) {
        return NextResponse.json(
          { success: false, error: 'ID dan nama mitra harus diisi.' },
          { status: 400 }
        );
      }

      const editRate = parseCommissionRate(commissionRate);
      if (editRate === null) {
        return NextResponse.json({ success: false, error: 'Komisi harus antara 0% dan 100%.' }, { status: 400 });
      }
      const existingMitra = await prisma.mitra.findFirst({ where: { id, tenantId } });
      if (!existingMitra) {
        return NextResponse.json(
          { success: false, error: 'Mitra tidak ditemukan.' },
          { status: 404 }
        );
      }

      const mitra = await prisma.mitra.update({
        where: { id: existingMitra.id },
        data: {
          name,
          phone,
          address,
          commissionRate: editRate,
          area,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'edit_mitra',
          detail: `Mengubah data mitra: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses memperbarui data mitra "${name}".`,
        mitra,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error processing mitra:', error);
    return serverError(error, 'api/mitra', 'Gagal memproses transaksi mitra.');
  }
}

/** Commission as a fraction 0..1 (default 10%); null when out of range. */
function parseCommissionRate(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return 0.1;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}
