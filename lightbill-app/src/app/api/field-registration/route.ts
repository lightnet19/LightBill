import { tenantLocale } from '@/lib/tenant-zone';
import { say } from '@/lib/i18n';
import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { contains, phoneContains } from '@/lib/text-search';
import { getServerBaseUrl } from '@/lib/server-url';
import { requireAnyStaff, requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { generatePppoeCredentials } from '@/lib/pppoe-generator';
import { approveRegistration, RegistrationError } from '@/lib/field-registration-service';
import { sendDirectNotification } from '@/lib/notification-service';
import { validateCustomerInput, customerInputError } from '@/lib/validation/customer';
import { serverError } from '@/lib/http';
import { alertPhones } from '@/lib/phone';

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const status = req.nextUrl.searchParams.get('status') || '';
  const search = req.nextUrl.searchParams.get('search') || '';

  const where: Prisma.CustomerRegistrationWhereInput = { tenantId: user.tenantId };
  if (status) where.status = status;

  // Only approvers see every submission; everyone else sees their own.
  if (!can(user, Action.APPROVE_REGISTRATION)) {
    where.submittedBy = user.id;
  }

  if (search) {
    where.OR = [
      { nameKtp: contains(search) },
      { nickname: contains(search) },
      ...phoneContains(search, user.country),
      { pppoeUser: contains(search) },
    ];
  }

  try {
    const registrations = await prisma.customerRegistration.findMany({
      where,
      include: {
        package: { select: { id: true, name: true, price: true, speed: true } },
        router: { select: { id: true, name: true } },
        submitter: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return Response.json(registrations);
  } catch (error) {
    return serverError(error, 'api/field-registration', 'Gagal mengambil data registrasi.');
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.SUBMIT_REGISTRATION);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const {
      nameKtp,
      nickname,
      phone,
      address,
      lat,
      lng,
      idType,
      idNumber,
      notes,
      odpId,
      odpPort,
      packageId,
      routerId,
      billingMode,
      billingDayFixed,
      paymentType,
      referralCode,
    } = body;

    // Required fields validation
    if (!nameKtp || !nickname || !phone || !address || !idNumber || !packageId || !routerId) {
      return Response.json({ error: 'Data registrasi tidak lengkap.' }, { status: 400 });
    }
    const invalid = customerInputError(validateCustomerInput(body, { country: user.country, required: ['nameKtp', 'nickname', 'phone', 'address', 'idNumber'] }));
    if (invalid) return invalid;
    const billingDay = Number(billingDayFixed || 1);
    if (!['FIXED_DATE', 'CYCLE'].includes(billingMode || 'FIXED_DATE') || !['prabayar', 'pascabayar'].includes(paymentType || 'pascabayar') ||
        !Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) {
      return Response.json({ error: 'Jenis pembayaran atau tanggal tagihan tidak valid.' }, { status: 400 });
    }

    // Verify tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId },
    });
    if (!tenant) {
      return Response.json({ error: 'Tenant tidak ditemukan.' }, { status: 404 });
    }

    // Verify package and router exist
    const selectedPackage = await prisma.package.findFirst({
      where: { id: packageId, tenantId: user.tenantId, isActive: true, type: { not: 'hotspot' } },
    });
    if (!selectedPackage) {
      return Response.json({ error: 'Paket layanan tidak ditemukan.' }, { status: 404 });
    }

    const selectedRouter = await prisma.router.findFirst({
      where: { id: routerId, tenantId: user.tenantId },
    });
    if (!selectedRouter) {
      return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
    }
    const odp = odpId ? await prisma.odp.findFirst({ where: { id: odpId, tenantId: user.tenantId }, select: { id: true, capacity: true } }) : null;
    if (odpId && !odp) {
      return Response.json({ error: 'ODP tidak ditemukan.' }, { status: 404 });
    }
    // One drop cable per port. Without an ODP a port number means nothing.
    const port = odp && odpPort !== undefined && odpPort !== null && odpPort !== '' ? Number(odpPort) : null;
    if (odp && port !== null) {
      if (!Number.isInteger(port) || port < 1 || port > odp.capacity) {
        return Response.json({ error: `Port ODP harus 1 sampai ${odp.capacity}.` }, { status: 400 });
      }
      const where = { tenantId: user.tenantId, odpId: odp.id, odpPort: port };
      const taken = await prisma.customer.count({ where }) + await prisma.customerRegistration.count({ where: { ...where, status: 'pending' } });
      if (taken > 0) {
        return Response.json({ error: `Port ${port} sudah dipakai atau sedang diajukan. Pilih port lain.` }, { status: 400 });
      }
    }

    // Generate PPPoE username (readable) and random password
    const creds = generatePppoeCredentials(nickname, idNumber);
    const pppoeUser = creds.username;
    const pppoePass = creds.password;

    // Check if PPPoE Username is already taken in Customer
    const duplicateCustomer = await prisma.customer.findFirst({
      where: { tenantId: user.tenantId, pppoeUser },
    });
    if (duplicateCustomer) {
      return Response.json({
        error: `Username PPPoE "${pppoeUser}" sudah digunakan oleh pelanggan lain. Hubungi admin untuk bantuan.`
      }, { status: 400 });
    }

    // Check if there is already a pending registration with this username or KTP NIK
    const duplicatePending = await prisma.customerRegistration.findFirst({
      where: {
        tenantId: user.tenantId,
        status: 'pending',
        OR: [
          { pppoeUser },
          { idNumber }
        ]
      }
    });

    if (duplicatePending) {
      return Response.json({
        error: `NIK "${idNumber}" atau Username "${pppoeUser}" memiliki pengajuan registrasi aktif yang masih pending.`
      }, { status: 400 });
    }

    // Auto-approve vs Manual approval workflow
    if (tenant.requireAdminApproval === false) {
      // 1. Save as pending first in DB to get an ID
      const registration = await prisma.customerRegistration.create({
        data: {
          tenantId: user.tenantId,
          submittedBy: user.id,
          nameKtp,
          nickname,
          phone,
          address,
          lat: lat ? parseFloat(lat) : null,
          lng: lng ? parseFloat(lng) : null,
          idType: idType || 'KTP',
          idNumber,
          notes,
          odpId: odpId || null,
          odpPort: port,
          packageId,
          routerId,
          pppoeUser,
          pppoePass,
          billingMode: billingMode || 'FIXED_DATE',
          billingDayFixed: billingDayFixed ? parseInt(billingDayFixed) : 1,
          paymentType: paymentType || 'pascabayar',
          status: 'pending', // Will be approved in the next line
          referralCode: referralCode || null,
        }
      });

      // 2. Perform auto-approval activation
      const approvedResult = await approveRegistration(
        registration.id,
        user.id, // Reviewed by the submitting user (or system admin context)
        user.tenantId
      );

      return Response.json({
        success: true,
        message: approvedResult.routerProvisioned
          ? 'Registrasi pelanggan baru berhasil diproses dan diaktifkan secara otomatis (Auto-Approve).'
          : `Registrasi disetujui otomatis, tetapi akun PPPoE belum dibuat di router (${approvedResult.routerError}). Jalankan Sinkronisasi Router.`,
        routerProvisioned: approvedResult.routerProvisioned,
        routerError: approvedResult.routerError,
        registration: approvedResult.registration,
        customer: approvedResult.customer,
      }, { status: 201 });
    }

    // Manual Approval Path: Create pending registration
    const registration = await prisma.customerRegistration.create({
      data: {
        tenantId: user.tenantId,
        submittedBy: user.id,
        nameKtp,
        nickname,
        phone,
        address,
        lat: lat ? parseFloat(lat) : null,
        lng: lng ? parseFloat(lng) : null,
        idType: idType || 'KTP',
        idNumber,
        notes,
        odpId: odpId || null,
        odpPort: port,
        packageId,
        routerId,
        pppoeUser,
        pppoePass,
        billingMode: billingMode || 'FIXED_DATE',
        billingDayFixed: billingDayFixed ? parseInt(billingDayFixed) : 1,
        paymentType: paymentType || 'pascabayar',
        status: 'pending',
        referralCode: referralCode || null,
      },
      include: {
        package: { select: { name: true } },
      }
    });

    // Notify admins of new pending registration via WhatsApp
    const uniqueNotify = alertPhones(tenant);

    if (uniqueNotify.length > 0) {
      // Configured address only: a Host header must not decide where an admin is sent.
      const detailLink = `${getServerBaseUrl(null, tenant)}/dashboard/registrasi`;
      const { language: lang } = await tenantLocale(user.tenantId);
      const adminMessage = say(lang,
        `🔔 *PENDAFTARAN BARU (LAPANGAN)*\n\nHalo Admin, ada pendaftaran pelanggan baru oleh teknisi lapangan:\n\n• *Teknisi:* ${user.name}\n• *Pelanggan:* ${nameKtp}\n• *No. HP:* ${phone}\n• *Alamat:* ${address}\n• *Paket:* ${registration.package.name}\n• *PPPoE User:* \`${pppoeUser}\`\n\nSilakan tinjau dan setujui pendaftaran ini di dashboard:\n🔗 ${detailLink}`,
        `🔔 *NEW FIELD REGISTRATION*\n\nHello Admin, a field technician registered a new customer:\n\n• *Technician:* ${user.name}\n• *Customer:* ${nameKtp}\n• *Phone:* ${phone}\n• *Address:* ${address}\n• *Package:* ${registration.package.name}\n• *PPPoE user:* \`${pppoeUser}\`\n\nPlease review and approve it in the dashboard:\n🔗 ${detailLink}`);

      for (const phoneNum of uniqueNotify) {
        sendDirectNotification(user.tenantId, { phone: phoneNum }, {
          subject: say(lang, 'PENDAFTARAN BARU (LAPANGAN)', 'New field registration'),
          text: adminMessage
        }).catch((err) => {
          console.error(`[Notify Admin Reg] Gagal kirim notifikasi ke ${phoneNum}:`, err);
        });
      }
    }

    return Response.json({
      success: true,
      message: 'Registrasi pelanggan baru berhasil diajukan dan menunggu persetujuan admin.',
      registration,
    }, { status: 201 });

  } catch (error) {
    if (error instanceof RegistrationError) {
      return Response.json({ success: false, error: error.message }, { status: 409 });
    }
    console.error('[Field Reg POST Error]', error);
    return serverError(error, 'api/field-registration', 'Terjadi kesalahan internal sistem.');
  }
}
