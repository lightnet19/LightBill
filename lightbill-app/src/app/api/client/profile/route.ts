import { NextRequest, NextResponse } from 'next/server';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import prisma from '@/lib/prisma';

export async function PUT(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const body = await req.json();
    const { email } = body;

    // Basic validation
    if (email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (typeof email !== 'string' || !emailRegex.test(email.trim())) {
        return NextResponse.json({ error: 'Format email tidak valid.' }, { status: 400 });
      }
    }

    const updatedCustomer = await prisma.customer.update({
      where: { id: client.id },
      data: {
        email: email ? email.trim() : null
      }
    });

    return NextResponse.json({
      success: true,
      email: updatedCustomer.email
    });
  } catch (error) {
    console.error('[Client Profile Update API Error]', error);
    return NextResponse.json({ error: 'Gagal memperbarui profil.' }, { status: 500 });
  }
}
