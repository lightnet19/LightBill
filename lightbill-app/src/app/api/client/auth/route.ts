import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
    const { identifier, phone } = await req.json();
    if (!identifier || !phone) {
      return NextResponse.json(
        { error: 'ID Pelanggan / PPPoE Username dan Nomor HP WhatsApp harus diisi.' },
        { status: 400 }
      );
    }

    // Clean inputs
    const cleanIdentifier = identifier.trim();
    const cleanPhone = phone.replace(/[^0-9]/g, '');

    // Search customer by ID or pppoeUser AND match phone suffix to avoid formatting discrepancies
    // Matches if input phone matches database phone (checking exact match or suffix match)
    const customer = await prisma.customer.findFirst({
      where: {
        OR: [
          { id: cleanIdentifier },
          { pppoeUser: cleanIdentifier }
        ]
      },
      include: {
        tenant: true
      }
    });

    if (!customer) {
      return NextResponse.json(
        { error: 'Kredensial salah. Pelanggan tidak ditemukan.' },
        { status: 404 }
      );
    }

    // Verify phone number (compare clean versions, allowing suffix match e.g. last 8 digits)
    const dbPhone = customer.phone ? customer.phone.replace(/[^0-9]/g, '') : '';
    const isPhoneMatch = dbPhone.endsWith(cleanPhone.slice(-8)) || cleanPhone.endsWith(dbPhone.slice(-8));

    if (!isPhoneMatch) {
      return NextResponse.json(
        { error: 'Nomor WhatsApp tidak cocok dengan data terdaftar.' },
        { status: 401 }
      );
    }

    // Generate token: client_<customerId>:<tenantId> encoded in Base64
    const rawToken = `client_${customer.id}:${customer.tenantId}`;
    const token = Buffer.from(rawToken).toString('base64');

    return NextResponse.json({
      success: true,
      token,
      customer: {
        id: customer.id,
        name: customer.name,
        pppoeUser: customer.pppoeUser,
        phone: customer.phone,
        status: customer.status,
        tenantName: customer.tenant.name,
        tenantSlug: customer.tenant.slug
      }
    });
  } catch (err: any) {
    console.error('[Client Auth API Error]', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem internal.' },
      { status: 500 }
    );
  }
}
