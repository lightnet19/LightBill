import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerBaseUrl } from '@/lib/server-url';
import { limitByIp } from '@/lib/rate-limit';
import { generatePppoeCredentials } from '@/lib/pppoe-generator';
import { sendDirectNotification } from '@/lib/notification-service';
import { validateCustomerInput, customerInputError } from '@/lib/validation/customer';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  try {
    let tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug }
    });

    if (!tenant) {
      tenant = await prisma.tenant.findUnique({
        where: { id: tenantSlug }
      });
    }

    if (!tenant) {
      return Response.json({ error: 'ISP (Tenant) tidak ditemukan.' }, { status: 404 });
    }

    // Fetch packages for this tenant
    // Only packages a new home customer can actually order.
    const packages = await prisma.package.findMany({
      where: { tenantId: tenant.id, isActive: true, type: { not: 'hotspot' } },
      select: {
        id: true,
        name: true,
        price: true,
        speed: true,
      }
    });

    return Response.json({
      success: true,
      tenantName: tenant.name,
      packages
    });
  } catch (err) {
    console.error('[Public Register Lookup Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  const limited = await limitByIp(req, 'public_register', 5, 60 * 60 * 1000);
  if (limited) return limited;

  try {
    let tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug }
    });

    if (!tenant) {
      tenant = await prisma.tenant.findUnique({
        where: { id: tenantSlug }
      });
    }

    if (!tenant) {
      return Response.json({ error: 'ISP (Tenant) tidak ditemukan.' }, { status: 404 });
    }

    const body = await req.json();
    const {
      nameKtp,
      nickname,
      phone,
      address,
      idType,
      idNumber,
      packageId,
      referralCode,
      lat,
      lng,
      notes
    } = body;

    // Required fields validation
    if (!nameKtp || !nickname || !phone || !address || !idNumber || !packageId) {
      return Response.json({ error: 'Data registrasi tidak lengkap.' }, { status: 400 });
    }
    const invalid = customerInputError(validateCustomerInput(body, { required: ['nameKtp', 'nickname', 'phone', 'address', 'idNumber'] }));
    if (invalid) return invalid;

    // Verify package exists
    const selectedPackage = await prisma.package.findFirst({
      where: { id: packageId, tenantId: tenant.id, isActive: true, type: { not: 'hotspot' } },
    });
    if (!selectedPackage) {
      return Response.json({ error: 'Paket layanan tidak ditemukan.' }, { status: 404 });
    }

    // Get the first router of this tenant
    const selectedRouter = await prisma.router.findFirst({
      where: { tenantId: tenant.id }
    });
    if (!selectedRouter) {
      return Response.json({ error: 'Belum ada router terkonfigurasi pada ISP ini.' }, { status: 400 });
    }

    // Generate PPPoE username (readable) and random password
    const creds = generatePppoeCredentials(nickname, idNumber);
    const pppoeUser = creds.username;
    const pppoePass = creds.password;

    // Check if PPPoE Username is already taken in Customer
    const duplicateCustomer = await prisma.customer.findFirst({
      where: { tenantId: tenant.id, pppoeUser },
    });
    if (duplicateCustomer) {
      return Response.json({
        error: `Username PPPoE "${pppoeUser}" sudah digunakan. Silakan gunakan nama panggilan lain.`
      }, { status: 400 });
    }

    // Check if there is already a pending registration with this username or KTP NIK
    const duplicatePending = await prisma.customerRegistration.findFirst({
      where: {
        tenantId: tenant.id,
        status: 'pending',
        OR: [
          { pppoeUser },
          { idNumber }
        ]
      }
    });

    if (duplicatePending) {
      return Response.json({
        error: `NIK KTP atau Username "${pppoeUser}" memiliki pengajuan registrasi aktif yang masih pending.`
      }, { status: 400 });
    }

    // Create pending registration
    const registration = await prisma.customerRegistration.create({
      data: {
        tenantId: tenant.id,
        nameKtp,
        nickname,
        phone,
        address,
        lat: lat ? parseFloat(lat) : null,
        lng: lng ? parseFloat(lng) : null,
        idType: idType || 'KTP',
        idNumber,
        notes: notes || 'Pendaftaran mandiri (publik)',
        packageId,
        routerId: selectedRouter.id,
        pppoeUser,
        pppoePass,
        billingMode: 'FIXED_DATE',
        billingDayFixed: 1,
        paymentType: 'pascabayar',
        status: 'pending',
        referralCode: referralCode || null,
      },
      include: {
        package: { select: { name: true } },
      }
    });

    // Notify admins of new pending registration via WhatsApp
    const notifyNumbers: string[] = [];
    if (tenant.phone) notifyNumbers.push(tenant.phone);
    if (tenant.oltAlertAdminPhones) {
      try {
        const adminPhones = JSON.parse(tenant.oltAlertAdminPhones);
        if (Array.isArray(adminPhones)) {
          notifyNumbers.push(...adminPhones);
        }
      } catch {}
    }
    const uniqueNotify = Array.from(new Set(notifyNumbers.filter(Boolean)));

    if (uniqueNotify.length > 0) {
      // Configured address only: a Host header must not decide where an admin is sent.
      const detailLink = `${getServerBaseUrl(null, tenant)}/dashboard/registrasi`;
      const adminMessage = `🔔 *PENDAFTARAN MANDIRI BARU (PUBLIK)*\n\nHalo Admin, ada pendaftaran pelanggan baru secara mandiri:\n\n• *Pelanggan:* ${nameKtp}\n• *No. HP:* ${phone}\n• *Alamat:* ${address}\n• *Paket:* ${registration.package.name}\n• *Kode Referral:* ${referralCode || '-'}\n\nSilakan tinjau dan setujui pendaftaran ini di dashboard:\n🔗 ${detailLink}`;

      for (const phoneNum of uniqueNotify) {
        sendDirectNotification(tenant.id, { phone: phoneNum }, {
          subject: 'PENDAFTARAN MANDIRI BARU',
          text: adminMessage
        }).catch((err) => {
          console.error(`[Notify Admin Public Reg] Gagal kirim notifikasi ke ${phoneNum}:`, err);
        });
      }
    }

    return Response.json({
      success: true,
      message: 'Registrasi mandiri berhasil diajukan dan sedang menunggu persetujuan admin ISP.',
      registrationId: registration.id
    }, { status: 201 });

  } catch (error) {
    console.error('[Public Reg POST Error]', error);
    return Response.json({ error: 'Terjadi kesalahan internal.' }, { status: 500 });
  }
}
