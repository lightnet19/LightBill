import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { accountState, restartSession } from '@/lib/router-account';
import { errorMessage } from '@/lib/errors';
import { isUniqueViolation } from '@/lib/prisma-errors';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const router = await prisma.router.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  try {
    const { action, payload } = await req.json();
    const client = getRouterClient(router);

    switch (action) {
      case 'push': {
        const { customerId } = payload;
        const customer = await prisma.customer.findFirst({
          where: { id: customerId, tenantId: user.tenantId, routerId: router.id },
          include: { package: true },
        });

        if (!customer || !customer.pppoeUser || !customer.pppoePass) {
          return Response.json({ error: 'Data pelanggan atau kredensial PPPoE tidak lengkap.' }, { status: 400 });
        }

        const success = await client.createPPPoESecret({
          name: customer.pppoeUser,
          password: customer.pppoePass,
          service: 'pppoe',
          ...accountState(customer.status, customer.package?.profileName),
          comment: `LNB-${customer.name}`,
        });

        if (!success) {
          throw new Error('MikroTik API gagal membuat secret baru.');
        }

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_push',
            detail: `Push pelanggan ${customer.name} ke router ${router.name}`,
          },
        });

        return Response.json({ success: true, message: 'Berhasil membuat akun PPPoE di MikroTik.' });
      }

      case 'fix': {
        const { customerId } = payload;
        const customer = await prisma.customer.findFirst({
          where: { id: customerId, tenantId: user.tenantId, routerId: router.id },
          include: { package: true },
        });

        if (!customer || !customer.pppoeUser || !customer.pppoePass) {
          return Response.json({ error: 'Data pelanggan atau kredensial PPPoE tidak lengkap.' }, { status: 400 });
        }

        const success = await client.updatePPPoESecret(customer.pppoeUser, {
          password: customer.pppoePass,
          service: 'pppoe',
          ...accountState(customer.status, customer.package?.profileName),
          comment: `LNB-${customer.name}`,
        });

        if (!success) {
          throw new Error('MikroTik API gagal memperbarui secret.');
        }
        // A running session keeps the old profile. When it could not be ended,
        // the network-ping cron tries again.
        const dropped = await restartSession(customer.id);
        await prisma.customer.updateMany({
          where: { id: customer.id, routerSyncPending: customer.routerSyncPending },
          data: { routerSyncPending: dropped ? null : customer.routerSyncPending ?? 'state' },
        });

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_fix',
            detail: `Perbaikan konfigurasi PPPoE pelanggan ${customer.name} di router ${router.name}`,
          },
        });

        return Response.json({ success: true, message: dropped
          ? 'Berhasil menyamakan profil PPPoE di MikroTik.'
          : 'Profil PPPoE sudah disamakan, tetapi sesi pelanggan belum terputus sehingga belum berlaku. Sistem akan mencoba lagi otomatis.' });
      }

      case 'import': {
        const { username, password, name, packageId } = payload;

        if (!username || !name || !packageId) {
          return Response.json({ error: 'Nama, Username PPPoE, dan Paket wajib diisi.' }, { status: 400 });
        }

        // Check if username already exists in DB
        const exist = await prisma.customer.findFirst({
          where: { tenantId: user.tenantId, pppoeUser: username },
        });

        if (exist) {
          return Response.json({ error: 'Username PPPoE sudah terdaftar di database.' }, { status: 400 });
        }

        const pkg = await prisma.package.findFirst({ where: { id: packageId, tenantId: user.tenantId }, select: { id: true } });
        if (!pkg) {
          return Response.json({ error: 'Paket tidak ditemukan.' }, { status: 400 });
        }

        // Store the account's real password: take it from the router when the
        // form did not send one (it used to fall back to "12345", which a later
        // "fix" would then push to the router).
        const secret = (await client.getPPPoESecrets()).find((s) => s.name === username);
        if (!secret) {
          return Response.json({ error: 'Secret PPPoE tidak ditemukan di router.' }, { status: 404 });
        }
        const pppoePass: string | undefined = password || secret.password || undefined;
        // An account that is switched off on the router is not a paying customer yet.
        const status = secret.disabled ? 'nonaktif' : secret.profile === 'isolir' ? 'isolir' : 'active';
        if (!pppoePass) {
          return Response.json({ error: 'Password PPPoE di router kosong; isi password saat impor.' }, { status: 400 });
        }

        let customer;
        try {
          customer = await prisma.customer.create({
          data: {
            tenantId: user.tenantId,
            routerId: router.id,
            packageId,
            name,
            pppoeUser: username,
            pppoePass,
            status,
            paymentType: 'pascabayar',
            notes: 'Diimpor langsung dari MikroTik',
          },
          });
        } catch (err) {
          if (isUniqueViolation(err)) {
            return Response.json({ error: 'Username PPPoE sudah terdaftar di database.' }, { status: 409 });
          }
          throw err;
        }

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_import',
            detail: `Impor pelanggan ${customer.name} dari router ${router.name}`,
          },
        });

        return Response.json({ success: true, customer, message: `Pelanggan berhasil diimpor ke database${status === 'active' ? '' : ` dengan status ${status === 'isolir' ? 'Isolir' : 'Nonaktif'}, sesuai akunnya di router`}.` });
      }

      case 'delete_mk': {
        const { username } = payload;
        if (!username) {
          return Response.json({ error: 'Username wajib diisi.' }, { status: 400 });
        }
        // Removing a billed customer's account here would cut them off without
        // a trace in billing; that goes through deleting or isolating the customer.
        const owner = await prisma.customer.findFirst({ where: { tenantId: user.tenantId, pppoeUser: username }, select: { name: true } });
        if (owner) {
          return Response.json({ error: `Secret ini milik pelanggan ${owner.name}. Hapus atau isolir pelanggan dari halaman Pelanggan.` }, { status: 409 });
        }

        const success = await client.deletePPPoESecret(username);
        if (!success) {
          throw new Error('MikroTik API gagal menghapus secret.');
        }

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_delete_mk',
            detail: `Hapus PPPoE Secret ${username} langsung di router ${router.name}`,
          },
        });

        return Response.json({ success: true, message: 'Berhasil menghapus secret PPPoE dari MikroTik.' });
      }

      default:
        return Response.json({ error: 'Aksi tidak valid.' }, { status: 400 });
    }
  } catch (error) {
    return Response.json({ success: false, error: errorMessage(error) || 'Terjadi kesalahan sistem.' }, { status: 502 });
  }
}
