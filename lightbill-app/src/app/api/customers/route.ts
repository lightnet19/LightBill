import { NextRequest } from 'next/server';
import { ispName } from '@/lib/isp-name';
import { isStillReferenced, isUniqueViolation } from '@/lib/prisma-errors';
import { formatLongDate, parseDay, parseDeadline } from '@/lib/time';
import prisma from '@/lib/prisma';
import { contains, phoneContains } from '@/lib/text-search';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { redactCustomer } from '@/lib/redact';
import { sendNotification } from '@/lib/notification-service';
import { accountDetailsMessage } from '@/lib/account-message';
import { say } from '@/lib/i18n';
import { tenantLocale } from '@/lib/tenant-zone';
import { pushAccount, removeAccount } from '@/lib/router-account';
import { billFinalUsage, holdOpenBills, billingDay, billSkippedMonths, endInactive, startInactive, endSuspension, isSuspended, settleBillsAfterReturn, startSuspension } from '@/lib/monthly-invoice';
import { PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { validateCustomerInput, customerInputError } from '@/lib/validation/customer';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.VIEW_CUSTOMERS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  // For the cards above the list, which a search or filter must not change.
  if (req.nextUrl.searchParams.get('counts')) {
    const rows = await prisma.customer.groupBy({ by: ['status'], where: { tenantId: user.tenantId }, _count: true });
    const of = (status: string) => rows.find((r) => r.status === status)?._count ?? 0;
    return Response.json({ all: rows.reduce((sum, r) => sum + r._count, 0), active: of('active'), isolir: of('isolir'), nonaktif: of('nonaktif') });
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
      { name: contains(search) },
      { pppoeUser: contains(search) },
      ...phoneContains(search, user.country),
      { address: contains(search) },
    ];
  }

  // A collector has to know what to ask for.
    const seesBills = can(user, Action.VIEW_BILLING) || can(user, Action.COLLECT_PAYMENTS);
  const customers = await prisma.customer.findMany({
    where,
    include: {
      ...(seesBills && { invoices: { where: { status: { in: [...PAYABLE_STATUSES] } }, select: { amount: true, totalAmount: true } } }),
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
  const withDebts = customers.map(({ invoices, ...c }) => (invoices
    ? { ...c, unpaid: { count: invoices.length, total: invoices.reduce((sum, i) => sum + (i.totalAmount ?? i.amount), 0) } }
    : c));
  return Response.json(redactCustomer(withDebts, user));
}

/** Customer.pppoeUser is unique per ISP (the only unique field these handlers write). */
function duplicatePppoe() {
  return Response.json({ error: 'Username PPPoE sudah dipakai pelanggan lain.' }, { status: 409 });
}

/** 400 when a router, package or ODP sent by the client is not this ISP's own. */
async function foreignReference(tenantId: string, body: { routerId?: unknown; packageId?: unknown; odpId?: unknown }) {
  const own = { tenantId };
  if (body.routerId !== undefined && !(typeof body.routerId === 'string' && await prisma.router.findFirst({ where: { id: body.routerId, ...own }, select: { id: true } }))) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 400 });
  }
  if (body.packageId !== undefined && !(typeof body.packageId === 'string' && await prisma.package.findFirst({ where: { id: body.packageId, ...own }, select: { id: true } }))) {
    return Response.json({ error: 'Paket tidak ditemukan.' }, { status: 400 });
  }
  if (body.odpId && !(typeof body.odpId === 'string' && await prisma.odp.findFirst({ where: { id: body.odpId, ...own }, select: { id: true } }))) {
    return Response.json({ error: 'ODP tidak ditemukan.' }, { status: 400 });
  }
  return null;
}

/** Tells the form when the router did not take a change the database has. */
const routerReport = (push: { ok: boolean; error?: string }) => (push.ok ? {} : { routerError: push.error });

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_CUSTOMERS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();

  if (body.action === 'assign_port') {
    const foreign = await foreignReference(user.tenantId, { odpId: body.odpId });
    if (foreign) return foreign;
    if (body.odpId && body.odpPort != null) {
      const odp = await prisma.odp.findFirst({ where: { id: body.odpId, tenantId: user.tenantId }, select: { capacity: true } });
      if (!Number.isInteger(body.odpPort) || body.odpPort < 1 || body.odpPort > odp!.capacity) {
        return Response.json({ error: `Port ODP harus 1 sampai ${odp!.capacity}.` }, { status: 400 });
      }
    }
    const target = { id: String(body.customerId ?? ''), tenantId: user.tenantId };
    if (!(await prisma.customer.findFirst({ where: target, select: { id: true } }))) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }
    // One drop cable per port: whoever held it is taken off, together with the assignment.
    const occupied = { tenantId: user.tenantId, odpId: body.odpId, odpPort: body.odpPort, id: { not: target.id } };
    const { customer, replaced } = await prisma.$transaction(async (tx) => {
      const replaced = body.odpId && body.odpPort ? await tx.customer.findMany({ where: occupied, select: { name: true } }) : [];
      if (replaced.length > 0) await tx.customer.updateMany({ where: occupied, data: { odpId: null, odpPort: null, attenuation: null } });
      const customer = await tx.customer.update({
        where: target,
        data: {
          odpId: body.odpId,
          odpPort: body.odpPort,
          attenuation: body.attenuation ? parseFloat(body.attenuation) : null,
        },
      });
      return { customer, replaced };
    });

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_assign_port',
        detail: body.odpId 
          ? `Menghubungkan pelanggan ${customer.name} ke ODP Port ${body.odpPort} (Redaman: ${body.attenuation ?? '-'} dBm)${replaced.length > 0 ? `. Dilepas dari port itu: ${replaced.map((c) => c.name).join(', ')}` : ''}`
          : `Memutuskan koneksi ODP pelanggan ${customer.name}`
      }
    });

    return Response.json({ success: true, customer: redactCustomer(customer, user) });
  }

  if (body.action === 'set_grace_period') {
    const { customerId, gracePeriodUntil, gracePeriodReason } = body;
    
    // The promised date itself still counts: grace ends when that day ends.
    const graceUntil = gracePeriodUntil ? parseDeadline(gracePeriodUntil, user.timezone) : null;
    if (gracePeriodUntil && !graceUntil) {
      return Response.json({ error: 'Tanggal penangguhan tidak valid.' }, { status: 400 });
    }

    const known = typeof customerId === 'string' && await prisma.customer.findFirst({ where: { id: customerId, tenantId: user.tenantId }, select: { id: true } });
    if (!known) return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });

    let customer = await prisma.customer.update({
      where: { id: customerId, tenantId: user.tenantId },
      data: {
        gracePeriodUntil: graceUntil,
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
        detail: graceUntil
          ? `Memberikan penangguhan pembayaran s/d ${formatLongDate(graceUntil, user.timezone)} untuk ${customer.name}. Alasan: ${gracePeriodReason}`
          : `Menghapus penangguhan pembayaran untuk ${customer.name}`
      }
    });

    // Someone already cut off goes back online for the promised days. The
    // auto-isolir cuts them off again when the promise passes unpaid.
    let push: { ok: boolean; error?: string } = { ok: true };
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { graceReconnects: true } });
    if (graceUntil && graceUntil > new Date() && tenant.graceReconnects) {
      const back = await prisma.customer.updateMany({
        where: { id: customer.id, status: 'isolir', OR: [{ suspendType: null }, { suspendType: { not: 'sementara' } }] },
        data: { status: 'active' },
      });
      if (back.count === 1) {
        const account = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { router: true, package: true } });
        push = await pushAccount(account);
        customer = { ...customer, status: account.status };
        await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_grace_reconnect', detail: `Internet ${customer.name} dinyalakan kembali selama penangguhan` } });
      }
    }

    return Response.json({ success: true, customer: redactCustomer(customer, user), ...routerReport(push) });
  }

  if (body.action === 'suspend_temporary') {
    const { customerId, reason } = body;

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId },
      include: { router: true, package: true }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    if (customer.status === 'nonaktif') {
      return Response.json({ error: 'Pelanggan ini sudah nonaktif. Aktifkan dulu sebelum menghentikannya sementara.' }, { status: 409 });
    }

    const updatedCustomer = await prisma.customer.update({
      where: { id: customerId },
      data: startSuspension(customer)
    });

    await holdOpenBills(customerId, 'this month');

    const push = await pushAccount({ ...customer, status: 'isolir' });
    if (!push.ok) console.warn(`[Suspend Temporary] Gagal mengupdate MikroTik untuk ${customer.name}: ${push.error}`);

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_suspend_temporary',
        detail: `Menghentikan sementara layanan pelanggan ${customer.name}. Alasan: ${reason || '-'}`
      }
    });

    return Response.json({ success: true, customer: redactCustomer(updatedCustomer, user), ...routerReport(push) });
  }

  if (body.action === 'reactivate_from_suspend') {
    const { customerId } = body;

    const customer = await prisma.customer.findUnique({
      where: { id: customerId, tenantId: user.tenantId },
      include: { router: true, package: true }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    if (customer.suspendType !== 'sementara') {
      return Response.json({ error: 'Pelanggan ini tidak sedang berhenti sementara.' }, { status: 409 });
    }

    const wasSuspended = isSuspended(customer);
    const updatedCustomer = await prisma.customer.update({
      where: { id: customerId },
      data: { status: 'active', ...(await endSuspension(customer)) }
    });
    if (wasSuspended) await settleBillsAfterReturn(customerId);

    const push = await pushAccount({ ...customer, status: 'active' });
    if (!push.ok) console.warn(`[Reactivate Customer] Gagal mengupdate MikroTik untuk ${customer.name}: ${push.error}`);

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'customer_reactivate_temporary',
        detail: `Mengaktifkan kembali layanan pelanggan ${customer.name} dari berhenti sementara.`
      }
    });

    return Response.json({ success: true, customer: redactCustomer(updatedCustomer, user), ...routerReport(push) });
  }

  const invalid = customerInputError(validateCustomerInput(body, { country: user.country, required: ['name'] }));
  if (invalid) return invalid;
  const foreign = await foreignReference(user.tenantId, { routerId: body.routerId ?? null, packageId: body.packageId ?? null });
  if (foreign) return foreign;

  const status = body.status || 'active';
  const activatedAt = status === 'active' ? new Date() : null;

  let customer;
  try {
    customer = await prisma.customer.create({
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
        activatedAt: body.activatedAt ? parseDay(body.activatedAt, user.timezone) : activatedAt,
        installDate: parseDay(body.installDate, user.timezone) ?? new Date(),
        notes: body.notes || null,
      },
      include: { router: { select: { id: true, name: true } }, package: { select: { id: true, name: true, speed: true, price: true } } },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return duplicatePppoe();
    throw err;
  }

  const account = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { router: true, package: true } });
  const push = await pushAccount(account, { create: true });
  if (!push.ok) console.warn(`[Customer Create] Akun PPPoE ${customer.name} belum dibuat di router: ${push.error}`);

  // Send the credentials only once the account works on the router.
  if (push.ok) {
    const isp = await ispName(user.tenantId);
    const msg = accountDetailsMessage(customer, isp, await tenantLocale(user.tenantId));
    
    // Asynchronous fire-and-forget notification trigger (multi-channel routing / fallback)
    sendNotification(customer.id, {
      subject: say((await tenantLocale(user.tenantId)).language, `Detail koneksi ${isp}`, `${isp} connection details`),
      text: msg
    }).catch(err => {
      console.error('[Auto Notification PPPoE Creds]', err);
    });
  }

  await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_create', detail: `Menambah pelanggan ${customer.name}` } });
  return Response.json({ ...redactCustomer(customer, user), ...routerReport(push) }, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_CUSTOMERS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const body = await req.json();

  const existingCustomer = await prisma.customer.findUnique({
    where: { id: body.id, tenantId: user.tenantId },
    include: { router: true, package: true }
  });

  if (!existingCustomer) {
    return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  }

  // Validate only fields that change, so records with legacy formats can
  // still be edited (e.g. a status toggle resends every field unchanged).
  const changed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if ((existingCustomer as Record<string, unknown>)[k] !== v) changed[k] = v;
  }
  const invalidUpdate = customerInputError(validateCustomerInput(changed, { country: user.country }));
  if (invalidUpdate) return invalidUpdate;
  const foreign = await foreignReference(user.tenantId, { routerId: changed.routerId, packageId: changed.packageId });
  if (foreign) return foreign;

  // Callers who cannot see secret fields cannot change them either (their edit
  // form never received the current values). An empty password never
  // overwrites the stored one.
  const canSecrets = can(user, Action.VIEW_CUSTOMER_SECRETS);
  const pppoePass = canSecrets && body.pppoePass ? body.pppoePass : undefined;
  const idNumber = canSecrets ? body.idNumber : undefined;

  // Changing the login phone number or deactivating the customer ends their
  // customer-portal sessions.
  const revokePortalSessions =
    (body.phone !== undefined && body.phone !== existingCustomer.phone) ||
    (body.status === 'nonaktif' && existingCustomer.status !== 'nonaktif');

  let activatedAt = existingCustomer.activatedAt;
  // Only activating an inactive customer starts a subscription. Imported ones are
  // already in service without a date; stamping today would move their billing day
  // and prorate the month.
  if (body.status === 'active' && existingCustomer.status === 'nonaktif' && !existingCustomer.activatedAt) {
    activatedAt = new Date();
  }

  // The edit form can also end a temporary stop, by setting another status.
  const leaves = body.status === 'nonaktif' && existingCustomer.status !== 'nonaktif';
  const returnsFrom = existingCustomer.status === 'nonaktif' && body.status !== undefined && body.status !== 'nonaktif' ? await endInactive(existingCustomer) : null;
  const endsSuspension = isSuspended(existingCustomer) && body.status === 'active';
  const suspensionEnd = leaves ? await startInactive(existingCustomer) : endsSuspension ? await endSuspension(existingCustomer) : returnsFrom ?? {};

  let customer;
  try {
    customer = await prisma.customer.update({
      where: { id: body.id, tenantId: user.tenantId },
      data: {
        routerId: body.routerId, packageId: body.packageId, name: body.name,
        phone: body.phone, address: body.address, lat: body.lat, lng: body.lng,
        pppoeUser: body.pppoeUser, pppoePass,
        ipAddress: body.ipAddress, macAddress: body.macAddress,
        status: body.status, paymentType: body.paymentType, notes: body.notes,
        idType: body.idType, idNumber,
        billingMode: body.billingMode,
        billingDayFixed: body.billingDayFixed ? parseInt(body.billingDayFixed) : undefined,
        activatedAt: body.activatedAt ? parseDay(body.activatedAt, user.timezone) : activatedAt,
        ...suspensionEnd,
        ...(revokePortalSessions ? { clientTokenVersion: { increment: 1 } } : {}),
      },
      include: { router: { select: { id: true, name: true } }, package: { select: { id: true, name: true, speed: true, price: true } } },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return duplicatePppoe();
    throw err;
  }
  if (endsSuspension || returnsFrom) await settleBillsAfterReturn(customer.id);
  if (leaves) await holdOpenBills(customer.id, 'next month');
  const finalBills = leaves ? await billFinalUsage(existingCustomer, customer.id) : [];
  if (finalBills.length > 0) {
    await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'invoice_final', detail: `${customer.name} dinonaktifkan: hari terpakai ditagih pada tagihan ${finalBills.join(', ')}` } });
  }
  // Only when the schedule itself changed: other edits never create a bill.
  const rescheduled = customer.paymentType !== existingCustomer.paymentType || billingDay(customer, user.timezone) !== billingDay(existingCustomer, user.timezone);
  const billedNow = rescheduled ? await billSkippedMonths(existingCustomer, customer.id) : [];
  if (billedNow.length > 0) {
    await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'invoice_schedule_change', detail: `Jadwal tagih ${customer.name} diubah: tagihan ${billedNow.join(', ')} dibuat sekarang karena tidak tercakup jadwal baru` } });
  }
  if (customer.status === 'isolir' && existingCustomer.status !== 'isolir') {
    await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_isolir', detail: `Mengisolir ${customer.name}: diubah lewat data pelanggan` } });
  }

  // Bring the router in line when something it holds has changed.
  const after = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { router: true, package: true } });
  let push: { ok: boolean; error?: string } = { ok: true };
  const moved = after.routerId !== existingCustomer.routerId || after.pppoeUser !== existingCustomer.pppoeUser;
  if (moved) {
    const removed = await removeAccount(existingCustomer);
    push = await pushAccount(after, { create: true });
    if (push.ok) push = removed;
  } else if (after.status !== existingCustomer.status || after.package.profileName !== existingCustomer.package.profileName || after.pppoePass !== existingCustomer.pppoePass) {
    push = await pushAccount(after, { create: true });
  }
  return Response.json({ ...redactCustomer(customer, user), ...routerReport(push), ...(billedNow.length > 0 ? { billedNow } : {}), ...(finalBills.length > 0 ? { finalBills } : {}) });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_CUSTOMERS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { id } = await req.json();
  // Without an id the lookup below would match, and delete, any customer.
  if (typeof id !== 'string' || !id) return Response.json({ error: 'ID pelanggan wajib diisi.' }, { status: 400 });
  const customer = await prisma.customer.findFirst({ where: { id, tenantId: user.tenantId }, include: { router: true, package: true } });
  if (!customer) return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  const devices = await prisma.deviceAsset.count({ where: { customerId: customer.id, status: 'INSTALLED' } });
  if (devices > 0) {
    return Response.json({ error: `${customer.name} masih memegang ${devices} perangkat inventaris. Catat pengembaliannya dulu, atau ubah statusnya menjadi Nonaktif.` }, { status: 409 });
  }
  try {
    await prisma.customer.delete({ where: { id: customer.id } });
  } catch (err) {
    if (!isStillReferenced(err)) throw err;
    return Response.json({ error: `${customer.name} memiliki riwayat (tagihan, tiket, atau lainnya) sehingga tidak dapat dihapus. Ubah statusnya menjadi Nonaktif.` }, { status: 409 });
  }
  const push = await removeAccount(customer);
  await prisma.activityLog.create({ data: { tenantId: user.tenantId, staffId: user.id, action: 'customer_delete', detail: `Menghapus pelanggan ${customer.name}` } });
  return Response.json({ success: true, ...routerReport(push) });
}
