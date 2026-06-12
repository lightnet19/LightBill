import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { sendNotification } from '@/lib/notification-service';
import { getRouterClient } from '@/lib/mikrotik';
import { verifyCustomerLimit, verifySubscriptionActive } from '@/lib/subscription-guard';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  const search = req.nextUrl.searchParams.get('search') || '';
  const status = req.nextUrl.searchParams.get('status') || '';
  const routerId = req.nextUrl.searchParams.get('routerId') || '';
  const packageId = req.nextUrl.searchParams.get('packageId') || '';

  const where: Record<string, unknown> = { tenantId: user.tenantId };
  if (status) where.status = status;
  if (routerId) where.routerId = routerId;
  if (packageId) where.packageId = packageId;
  if (search) {
    where.OR = [
      { name: { contains: search } },
      { pppoeUser: { contains: search } },
      { phone: { contains: search } },
      { address: { contains: search } },
    ];
  }

  const customers = await prisma.customer.findMany({
    where,
    include: {
      router: { select: { id: true, name: true } },
      package: { select: { id: true, name: true, speed: true, price: true, profileName: true } },
      ontDevice: {
        select: {
          id: true,
          sn: true,
          ponPort: true,
          onuId: true,
          onuType: true,
          rxPower: true,
          txPower: true,
          status: true,
          lastPolled: true,
          olt: { select: { id: true, name: true } }
        }
      },
      deviceAssets: {
        select: {
          id: true,
          category: true,
          brand: true,
          model: true,
          sn: true,
          macAddress: true,
          status: true,
          notes: true
        }
      }
    },
    orderBy: { name: 'asc' },
  });
  return Response.json(customers);
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  const body = await req.json();

  if (body.action === 'assign_port') {
    // If assigning to a port, first free up this port from any other customer to avoid duplicate occupancy
    if (body.odpId && body.odpPort) {
      await prisma.customer.updateMany({
        where: {
          tenantId: user.tenantId,
          odpId: body.odpId,
          odpPort: body.odpPort,
          id: { not: body.customerId }
        },
        data: {
          odpId: null,
          odpPort: null,
          attenuation: null
        }
      });
    }

    // Now update the target customer
    const customer = await prisma.customer.update({
      where: { id: body.customerId, tenantId: user.tenantId },
      data: {
        odpId: body.odpId,
        odpPort: body.odpPort,
        attenuation: body.attenuation ? parseFloat(body.attenuation) : null,
      }
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_assign_port',
        detail: body.odpId 
          ? `Menghubungkan pelanggan ${customer.name} ke ODP Port ${body.odpPort} (Redaman: ${body.attenuation} dBm)`
          : `Memutuskan koneksi ODP pelanggan ${customer.name}`
      }
    });

    return Response.json({ success: true, customer });
  }

  if (body.action === 'set_grace_period') {
    const { customerId, gracePeriodUntil, gracePeriodReason } = body;
    
    // Validasi otorisasi
    if (user.role !== 'admin' && user.role !== 'kasir') {
      return Response.json({ error: 'Hanya Admin atau Kasir yang dapat memberikan tangguhan pembayaran.' }, { status: 403 });
    }

    const customer = await prisma.customer.update({
      where: { id: customerId, tenantId: user.tenantId },
      data: {
        gracePeriodUntil: gracePeriodUntil ? new Date(gracePeriodUntil) : null,
        gracePeriodReason: gracePeriodReason || null,
        gracePeriodCreatedAt: gracePeriodUntil ? new Date() : null,
      }
    });

    // Catat log audit aktivitas
    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_grace_period',
        detail: gracePeriodUntil
          ? `Memberikan penangguhan pembayaran s/d ${new Date(gracePeriodUntil).toLocaleDateString('id-ID')} untuk ${customer.name}. Alasan: ${gracePeriodReason}`
          : `Menghapus penangguhan pembayaran untuk ${customer.name}`
      }
    });

    return Response.json({ success: true, customer });
  }

  if (body.action === 'suspend_temporary') {
    const { customerId, reason } = body;
    if (user.role !== 'admin' && user.role !== 'kasir') {
      return Response.json({ error: 'Hanya Admin atau Kasir yang dapat memproses berhenti sementara.' }, { status: 403 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId },
      include: { router: true, package: true }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    const updatedCustomer = await prisma.customer.update({
      where: { id: customerId },
      data: {
        status: 'isolir',
        suspendType: 'sementara'
      }
    });

    const currentPeriod = new Date().toISOString().slice(0, 7);
    const invoice = await prisma.invoice.findFirst({
      where: {
        customerId,
        tenantId: user.tenantId,
        period: currentPeriod,
        status: { in: ['draft', 'terbit', 'jatuh_tempo'] }
      }
    });

    if (invoice) {
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'isolir' }
      });
    }

    if (customer.pppoeUser && customer.router) {
      try {
        const client = getRouterClient(customer.router);
        await client.updatePPPoESecret(customer.pppoeUser, {
          profile: 'isolir',
          disabled: false,
        });
        await client.removePPPoEActiveConnection(customer.pppoeUser).catch(() => {});
      } catch (err: any) {
        console.warn(`[Suspend Temporary] Gagal mengupdate MikroTik untuk ${customer.name}: ${err.message}`);
      }
    }

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_suspend_temporary',
        detail: `Menghentikan sementara layanan pelanggan ${customer.name}. Alasan: ${reason || '-'}`
      }
    });

    return Response.json({ success: true, customer: updatedCustomer });
  }

  if (body.action === 'reactivate_from_suspend') {
    const { customerId } = body;
    if (user.role !== 'admin' && user.role !== 'kasir') {
      return Response.json({ error: 'Hanya Admin atau Kasir yang dapat mengaktifkan kembali layanan.' }, { status: 403 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId },
      include: { router: true, package: true }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    const updatedCustomer = await prisma.customer.update({
      where: { id: customerId },
      data: {
        status: 'active',
        suspendType: null
      }
    });

    if (customer.pppoeUser && customer.router) {
      try {
        const client = getRouterClient(customer.router);
        await client.updatePPPoESecret(customer.pppoeUser, {
          profile: customer.package?.profileName || 'default',
          disabled: false,
        });
      } catch (err: any) {
        console.warn(`[Reactivate Customer] Gagal mengupdate MikroTik untuk ${customer.name}: ${err.message}`);
      }
    }

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_reactivate_temporary',
        detail: `Mengaktifkan kembali layanan pelanggan ${customer.name} dari berhenti sementara.`
      }
    });

    return Response.json({ success: true, customer: updatedCustomer });
  }

  // Limit check before customer creation
  const limitCheck = await verifyCustomerLimit(user.tenantId);
  if (!limitCheck.allowed) {
    return Response.json({ error: `Limit pelanggan terlampaui. Batas maksimal paket Anda adalah ${limitCheck.max} pelanggan. Silakan upgrade paket Anda.` }, { status: 402 });
  }

  const status = body.status || 'active';
  const activatedAt = status === 'active' ? new Date() : null;

  const customer = await prisma.customer.create({
    data: {
      tenantId: user.tenantId, routerId: body.routerId, packageId: body.packageId,
      name: body.name, phone: body.phone || null, address: body.address || null,
      lat: body.lat || null, lng: body.lng || null,
      pppoeUser: body.pppoeUser || null, pppoePass: body.pppoePass || null,
      ipAddress: body.ipAddress || null, macAddress: body.macAddress || null,
      status: status, paymentType: body.paymentType || 'pascabayar',
      idType: body.idType || 'KTP', idNumber: body.idNumber || null,
      billingMode: body.billingMode || 'FIXED_DATE',
      billingDayFixed: body.billingDayFixed ? parseInt(body.billingDayFixed) : 1,
      activatedAt: body.activatedAt ? new Date(body.activatedAt) : activatedAt,
      installDate: body.installDate ? new Date(body.installDate) : new Date(),
      notes: body.notes || null,
    },
    include: { router: { select: { id: true, name: true } }, package: { select: { id: true, name: true, speed: true, price: true } } },
  });

  // Automated credential dispatch trigger for newly added customers
  if (customer.phone) {
    const msg = `📢 *DETAIL KONEKSI LIGHT.BILL*\n\nHalo Kak *${customer.name}*,\n\nSelamat datang di Light.Bill ISP! Akun internet Anda telah terdaftar.\n\nBerikut rincian akun internet PPPoE Anda:\n\n• *Username:* \`${customer.pppoeUser || '-'}\`\n• *Password:* \`${customer.pppoePass || '-'}\`\n• *Paket:* ${customer.package?.name ?? '-'}\n• *Harga:* Rp ${(customer.package?.price || 0).toLocaleString('id-ID')}/bln\n• *Router:* ${customer.router?.name ?? '-'}\n\n_Harap simpan detail akun ini dengan baik untuk konfigurasi router/ONT Anda._\n\nTerima kasih atas kepercayaannya,\n*Light.Bill ISP*`;
    
    // Asynchronous fire-and-forget notification trigger (multi-channel routing / fallback)
    sendNotification(customer.id, {
      subject: 'DETAIL KONEKSI LIGHT.BILL',
      text: msg
    }).catch(err => {
      console.error('[Auto Notification PPPoE Creds]', err);
    });
  }

  await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_create', detail: `Menambah pelanggan ${customer.name}` } });
  return Response.json(customer, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  const body = await req.json();

  const existingCustomer = await prisma.customer.findUnique({
    where: { id: body.id, tenantId: user.tenantId }
  });

  if (!existingCustomer) {
    return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  }

  let activatedAt = existingCustomer.activatedAt;
  if (body.status === 'active' && !existingCustomer.activatedAt) {
    activatedAt = new Date();
  }

  const customer = await prisma.customer.update({
    where: { id: body.id, tenantId: user.tenantId },
    data: {
      routerId: body.routerId, packageId: body.packageId, name: body.name,
      phone: body.phone, address: body.address, lat: body.lat, lng: body.lng,
      pppoeUser: body.pppoeUser, pppoePass: body.pppoePass,
      ipAddress: body.ipAddress, macAddress: body.macAddress,
      status: body.status, paymentType: body.paymentType, notes: body.notes,
      idType: body.idType, idNumber: body.idNumber,
      billingMode: body.billingMode,
      billingDayFixed: body.billingDayFixed ? parseInt(body.billingDayFixed) : undefined,
      activatedAt: body.activatedAt ? new Date(body.activatedAt) : activatedAt,
    },
    include: { router: { select: { id: true, name: true } }, package: { select: { id: true, name: true, speed: true, price: true } } },
  });
  return Response.json(customer);
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  const subStatus = await verifySubscriptionActive(user.tenantId);
  if (!subStatus.active) {
    return Response.json({ error: 'Layanan ISP Anda ditangguhkan (suspended). Silakan hubungi Super Admin untuk mengaktifkan kembali.' }, { status: 402 });
  }

  if (user.role === 'teknisi') return Response.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await req.json();
  await prisma.customer.delete({ where: { id, tenantId: user.tenantId } });
  return Response.json({ success: true });
}
