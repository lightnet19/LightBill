import { formatMoney } from '@/lib/money';
import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { hashSync } from 'bcryptjs';
import { Action, isRole, ROLE_RANK, type Role } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { auditSecurity } from '@/lib/audit';
import { isStillReferenced } from '@/lib/prisma-errors';

const MIN_PASSWORD_LENGTH = 8;

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_STAFF);
    if (!guard.ok) return guard.response;
    const user = guard.user;


    const { searchParams } = new URL(request.url);
    const role = searchParams.get('role') || undefined;

    const staffList = await prisma.staff.findMany({
      where: {
        tenantId: user.tenantId,
        role: role ? role : undefined,
      },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        isActive: true,
        createdAt: true,
        totpEnabledAt: true,
        phone: true,
        telegramChatId: true,
      },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      // Only whether 2FA is on; secrets are never selected.
      staff: staffList.map(({ totpEnabledAt, ...rest }) => ({ ...rest, totpEnabled: !!totpEnabledAt })),
    });
  } catch (error) {
    console.error('Error fetching staff:', error);
    return serverError(error, 'api/staff', 'Gagal memuat daftar karyawan.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_STAFF);
    if (!guard.ok) return guard.response;
    const user = guard.user;


    const body = await request.json();
    const { action = 'create', id, name, username, password, role, isActive } = body;

    // Where this person hears about their tickets; left out means unchanged.
    const contact: { phone?: string | null; telegramChatId?: string | null } = {};
    for (const [key, pattern, error] of [
      ['phone', /^\+?[\d\s().-]{7,20}$/, 'Nomor WhatsApp tidak valid.'],
      ['telegramChatId', /^-?\d{4,20}$/, 'ID chat Telegram berupa angka (grup diawali tanda minus).'],
    ] as const) {
      if (body[key] === undefined || (action !== 'create' && action !== 'update')) continue;
      const value = String(body[key] ?? '').trim();
      if (value && !pattern.test(value)) return NextResponse.json({ success: false, error }, { status: 400 });
      contact[key] = value || null;
    }

    const actorRank = ROLE_RANK[user.role as Role] ?? 0;
    const activeOwners = await prisma.staff.count({
      where: { tenantId: user.tenantId, role: 'owner', isActive: true },
    });
    // Highest role the actor may grant: owners grant any role; others only
    // roles below their own. An installation without an active owner lets an
    // admin bootstrap the first owner/admin.
    const mayGrant = (r: string) => {
      if (!isRole(r)) return false;
      if (user.role === 'owner') return true;
      if (activeOwners === 0 && actorRank >= ROLE_RANK.admin) return true;
      return ROLE_RANK[r] < actorRank;
    };
    // The actor may manage an existing account only if it ranks below them
    // (owners manage everyone; everyone may edit their own profile).
    const mayManage = (target: { id: string; role: string }) =>
      target.id === user.id || user.role === 'owner' || (ROLE_RANK[target.role as Role] ?? 0) < actorRank;

    if (action === 'create') {
      if (!String(name ?? '').trim() || !String(username ?? '').trim() || !password || !role) {
        return NextResponse.json(
          { success: false, error: 'Nama, username, password, dan role harus diisi.' },
          { status: 400 }
        );
      }
      if (!mayGrant(role)) {
        return NextResponse.json({ success: false, error: 'Anda tidak berwenang memberikan role tersebut.' }, { status: 403 });
      }
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return NextResponse.json({ success: false, error: `Password minimal ${MIN_PASSWORD_LENGTH} karakter.` }, { status: 400 });
      }

      // Check if username already exists for this tenant
      const existing = await prisma.staff.findUnique({
        where: {
          tenantId_username: {
            tenantId: user.tenantId,
            username: username.toLowerCase().trim(),
          },
        },
      });

      if (existing) {
        return NextResponse.json(
          { success: false, error: 'Username sudah digunakan oleh karyawan lain.' },
          { status: 400 }
        );
      }

      const newStaff = await prisma.staff.create({
        data: {
          tenantId: user.tenantId,
          name,
          username: username.toLowerCase().trim(),
          passwordHash: hashSync(password, 10),
          role,
          isActive: isActive !== undefined ? isActive : true,
          ...contact,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_staff',
          detail: `Menambahkan karyawan baru: ${name} (${role})`,
        },
      });

      await auditSecurity(request, 'staff.create', { tenantId: user.tenantId, staffId: user.id }, `${newStaff.username} (${newStaff.role})`);
      return NextResponse.json({
        success: true,
        message: `Sukses menambahkan karyawan "${name}".`,
        staff: { id: newStaff.id, name: newStaff.name, username: newStaff.username, role: newStaff.role },
      });
    }

    if (action === 'update') {
      if (!id || !String(name ?? '').trim() || !String(username ?? '').trim() || !role) {
        return NextResponse.json(
          { success: false, error: 'ID, nama, username, dan role harus diisi.' },
          { status: 400 }
        );
      }

      const target = await prisma.staff.findFirst({ where: { id, tenantId: user.tenantId } });
      if (!target) {
        return NextResponse.json({ success: false, error: 'Karyawan tidak ditemukan.' }, { status: 404 });
      }
      if (!mayManage(target)) {
        return NextResponse.json({ success: false, error: 'Anda tidak berwenang mengubah akun ini.' }, { status: 403 });
      }
      const roleChanged = role !== target.role;
      const partner = roleChanged ? await partnerOf(target.id) : null;
      if (partner) {
        return NextResponse.json({ success: false, error: `Akun ini adalah login mitra ${partner.name}, jadi role-nya tidak dapat diubah.` }, { status: 409 });
      }
      if (roleChanged && (target.id === user.id || !mayGrant(role))) {
        return NextResponse.json({ success: false, error: 'Anda tidak berwenang mengubah role akun ini.' }, { status: 403 });
      }
      const deactivating = isActive === false && target.isActive;
      if (target.id === user.id && deactivating) {
        return NextResponse.json({ success: false, error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' }, { status: 400 });
      }
      if (target.role === 'owner' && target.isActive && (roleChanged || deactivating) && activeOwners <= 1) {
        return NextResponse.json({ success: false, error: 'Owner aktif terakhir tidak dapat diturunkan atau dinonaktifkan.' }, { status: 400 });
      }
      if (password && (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH)) {
        return NextResponse.json({ success: false, error: `Password minimal ${MIN_PASSWORD_LENGTH} karakter.` }, { status: 400 });
      }

      // Check username clash
      const clash = await prisma.staff.findFirst({
        where: {
          tenantId: user.tenantId,
          username: username.toLowerCase().trim(),
          NOT: { id },
        },
      });

      if (clash) {
        return NextResponse.json(
          { success: false, error: 'Username sudah digunakan oleh karyawan lain.' },
          { status: 400 }
        );
      }

      const updateData: Prisma.StaffUpdateInput = {
        name,
        username: username.toLowerCase().trim(),
        role,
        // Left out means unchanged: it must not switch a disabled account back on.
        isActive: isActive !== undefined ? isActive : target.isActive,
        ...contact,
      };

      if (password) {
        updateData.passwordHash = hashSync(password, 10);
      }
      // Revoke existing sessions when credentials, privileges or status change.
      if (password || roleChanged || deactivating) {
        updateData.tokenVersion = { increment: 1 };
      }

      const updated = await prisma.staff.update({
        where: { id: target.id },
        data: updateData,
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_staff',
          detail: `Mengubah data karyawan: ${name}`,
        },
      });

      await auditSecurity(request, 'staff.update', { tenantId: user.tenantId, staffId: user.id },
        `${updated.username}: role ${target.role}->${updated.role}, aktif ${target.isActive}->${updated.isActive}${updateData.passwordHash ? ', password diganti' : ''}`);
      return NextResponse.json({
        success: true,
        message: `Sukses memperbarui data karyawan "${name}".`,
        staff: { id: updated.id, name: updated.name, role: updated.role },
      });
    }

    if (action === 'reset_totp') {
      // For a colleague who lost their authenticator: they set 2FA up again
      // at their next login (mandatory when the ISP requires it).
      const target = id ? await prisma.staff.findFirst({ where: { id, tenantId: user.tenantId } }) : null;
      if (!target) {
        return NextResponse.json({ success: false, error: 'Karyawan tidak ditemukan.' }, { status: 404 });
      }
      if (target.id === user.id || !mayManage(target)) {
        return NextResponse.json({ success: false, error: 'Anda tidak berwenang mereset 2FA akun ini.' }, { status: 403 });
      }
      await prisma.staff.update({
        where: { id: target.id },
        data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null, tokenVersion: { increment: 1 } },
      });
      await auditSecurity(request, 'totp.reset', { tenantId: user.tenantId, staffId: user.id }, `2FA ${target.username} direset`);
      return NextResponse.json({ success: true, message: `2FA untuk "${target.name}" telah direset. Sesi akun tersebut diakhiri.` });
    }

    if (action === 'delete') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID karyawan harus diisi.' },
          { status: 400 }
        );
      }

      // Prevent self-deletion
      if (id === user.id) {
        return NextResponse.json(
          { success: false, error: 'Anda tidak dapat menghapus akun Anda sendiri.' },
          { status: 400 }
        );
      }

      const target = await prisma.staff.findFirst({ where: { id, tenantId: user.tenantId } });
      if (!target) {
        return NextResponse.json({ success: false, error: 'Karyawan tidak ditemukan.' }, { status: 404 });
      }
      if (!mayManage(target)) {
        return NextResponse.json({ success: false, error: 'Anda tidak berwenang menghapus akun ini.' }, { status: 403 });
      }
      if (target.role === 'owner' && target.isActive && activeOwners <= 1) {
        return NextResponse.json({ success: false, error: 'Owner aktif terakhir tidak dapat dihapus.' }, { status: 400 });
      }

      // The partner would keep a balance that nobody can log in to use.
      const partner = await partnerOf(target.id);
      if (partner) {
        return NextResponse.json({ success: false, error: `Akun ini adalah login mitra ${partner.name} (saldo ${formatMoney(partner.balance, user.currency)}). Bila dihapus, mitra tidak bisa masuk lagi. Nonaktifkan akunnya saja.` }, { status: 409 });
      }

      // These records go with the account: salaries paid and who took which device.
      const history = await Promise.all([
        prisma.payroll.count({ where: { staffId: target.id } }),
        prisma.attendance.count({ where: { staffId: target.id } }),
        prisma.incentiveLog.count({ where: { staffId: target.id } }),
        prisma.cashEntry.count({ where: { staffId: target.id } }),
        prisma.inventoryLog.count({ where: { actorId: target.id } }),
      ]);
      if (history.some((n) => n > 0)) {
        return NextResponse.json({ success: false, error: 'Karyawan ini punya riwayat gaji, absensi, insentif, atau inventaris yang akan ikut terhapus. Nonaktifkan akunnya saja.' }, { status: 409 });
      }

      const holding = await prisma.deviceAsset.count({ where: { staffId: target.id, status: { in: ['BORROWED', 'PENDING_HANDOVER'] } } });
      if (holding > 0) {
        return NextResponse.json({ success: false, error: `Karyawan ini masih memegang ${holding} perangkat inventaris. Catat pengembaliannya dulu.` }, { status: 409 });
      }

      const deleted = await prisma.staff.delete({
        where: { id: target.id },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'delete_staff',
          detail: `Menghapus karyawan: ${deleted.name}`,
        },
      });

      await auditSecurity(request, 'staff.delete', { tenantId: user.tenantId, staffId: user.id }, `${deleted.username} (${deleted.role})`);
      return NextResponse.json({
        success: true,
        message: `Sukses menghapus karyawan "${deleted.name}".`,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error) {
    if (isStillReferenced(error)) {
      return NextResponse.json({ success: false, error: 'Karyawan ini masih punya catatan pekerjaan, sehingga tidak dapat dihapus. Nonaktifkan akunnya saja.' }, { status: 409 });
    }
    console.error('Error modifying staff:', error);
    return serverError(error, 'api/staff', 'Gagal memproses data karyawan.');
  }
}

/** The reseller partner that logs in with this account. */
const partnerOf = (staffId: string) => prisma.mitra.findUnique({ where: { staffId }, select: { name: true, balance: true } });
