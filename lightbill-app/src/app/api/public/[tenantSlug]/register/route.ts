import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';
import { generatePppoeCredentials } from '@/lib/pppoe-generator';
import { sendDirectNotification } from '@/lib/notification-service';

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
    const packages = await prisma.package.findMany({
      where: { tenantId: tenant.id },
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
  } catch (err: any) {
    console.error('[Public Register Lookup Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  const rateLimitKey = getRateLimitKey(req, 'public_register');
  const rateLimitResult = checkRateLimit(rateLimitKey, 5, 60000); // 5 registrations per minute
  if (!rateLimitResult.success) {
    return Response.json(
      { error: 'Batas request terlampaui. Silakan coba beberapa saat lagi.' },
      { 
        status: 429,
        headers: {
          'Retry-After': Math.ceil((rateLimitResult.reset - Date.now()) / 1000).toString()
        }
      }
    );
  }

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

    // Verify package exists
    const selectedPackage = await prisma.package.findFirst({
      where: { id: packageId, tenantId: tenant.id },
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

    // Generate PPPoE Username & Password (identical)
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
      } catch (e) {}
    }
    const uniqueNotify = Array.from(new Set(notifyNumbers.filter(Boolean)));

    if (uniqueNotify.length > 0) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
      const detailLink = `${appUrl}/dashboard/registrasi`;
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

  } catch (error: any) {
    console.error('[Public Reg POST Error]', error);
    return Response.json({ error: 'Terjadi kesalahan internal.' }, { status: 500 });
  }
}
