import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';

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
          profile: customer.package?.profileName || 'default',
          comment: `LNB-${customer.name}`,
          disabled: customer.status !== 'active',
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
          profile: customer.package?.profileName || 'default',
          comment: `LNB-${customer.name}`,
          disabled: customer.status !== 'active',
        });

        if (!success) {
          throw new Error('MikroTik API gagal memperbarui secret.');
        }

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_fix',
            detail: `Perbaikan konfigurasi PPPoE pelanggan ${customer.name} di router ${router.name}`,
          },
        });

        return Response.json({ success: true, message: 'Berhasil menyamakan profil PPPoE di MikroTik.' });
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

        const customer = await prisma.customer.create({
          data: {
            tenantId: user.tenantId,
            routerId: router.id,
            packageId,
            name,
            pppoeUser: username,
            pppoePass: password || '12345',
            status: 'active',
            paymentType: 'pascabayar',
            notes: 'Diimpor langsung dari MikroTik',
          },
        });

        await prisma.activityLog.create({
          data: {
            tenantId: user.tenantId,
            staffId: user.id,
            action: 'customer_sync_import',
            detail: `Impor pelanggan ${customer.name} dari router ${router.name}`,
          },
        });

        return Response.json({ success: true, customer, message: 'Pelanggan berhasil diimpor ke database.' });
      }

      case 'delete_mk': {
        const { username } = payload;
        if (!username) {
          return Response.json({ error: 'Username wajib diisi.' }, { status: 400 });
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
