import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const revalidate = 0;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: routerId } = await params;
    
    // 1. Verifikasi Router
    const router = await prisma.router.findUnique({
      where: { id: routerId }
    });
    
    if (!router) {
      return NextResponse.json({ error: 'Router not found' }, { status: 404 });
    }

    // 2. Parse Payload (Mendukung JSON dan Form URL-Encoded)
    let body: any = {};
    const contentType = request.headers.get('content-type') || '';
    
    if (contentType.includes('application/json')) {
      body = await request.json();
    } else {
      // Fallback ke Form Data atau URLSearchParams
      const text = await request.text();
      const params = new URLSearchParams(text);
      body = Object.fromEntries(params.entries());
    }

    // Ambil parameter dari body atau query string (fallback)
    const { searchParams } = new URL(request.url);
    const action = (body.action || searchParams.get('action') || '').toLowerCase(); // 'up' | 'down'
    const username = body.username || body.user || searchParams.get('username') || searchParams.get('user') || '';
    const ip = body.ip || body.address || searchParams.get('ip') || searchParams.get('address') || '';
    const mac = body.mac || body.callerId || searchParams.get('mac') || searchParams.get('callerId') || '';
    const sessionId = body.sessionId || body.session || searchParams.get('sessionId') || searchParams.get('session') || null;
    const terminateCause = body.terminateCause || body.cause || searchParams.get('terminateCause') || searchParams.get('cause') || 'user request';

    if (!action || !username) {
      return NextResponse.json(
        { error: 'Missing required parameters: action and username/user' },
        { status: 400 }
      );
    }

    // 3. Temukan Pelanggan PPPoE
    const customer = await prisma.customer.findFirst({
      where: {
        routerId,
        pppoeUser: username,
        tenantId: router.tenantId
      }
    });

    if (!customer) {
      console.warn(`Webhook Warn: Customer with PPPoE user "${username}" not found on router "${routerId}"`);
      return NextResponse.json({ error: `Customer "${username}" not found` }, { status: 404 });
    }

    if (action === 'up') {
      // Tutup semua sesi aktif yang menggantung (stale sessions)
      await prisma.customerSessionHistory.updateMany({
        where: {
          customerId: customer.id,
          disconnectedAt: null
        },
        data: {
          disconnectedAt: new Date(),
          terminateCause: 'stale_connection_new_login'
        }
      });

      // Buat log sesi baru
      const session = await prisma.customerSessionHistory.create({
        data: {
          tenantId: router.tenantId,
          customerId: customer.id,
          routerId: router.id,
          sessionId,
          ipAddress: ip || customer.ipAddress,
          macAddress: mac || customer.macAddress,
          connectedAt: new Date()
        }
      });

      return NextResponse.json({ success: true, message: 'Session connected', data: session });
    } 
    
    if (action === 'down') {
      // Temukan sesi terakhir yang aktif
      const activeSession = await prisma.customerSessionHistory.findFirst({
        where: {
          customerId: customer.id,
          disconnectedAt: null
        },
        orderBy: {
          connectedAt: 'desc'
        }
      });

      if (activeSession) {
        const session = await prisma.customerSessionHistory.update({
          where: { id: activeSession.id },
          data: {
            disconnectedAt: new Date(),
            terminateCause
          }
        });
        return NextResponse.json({ success: true, message: 'Session disconnected', data: session });
      } else {
        // Jika tidak ada sesi aktif, buat sesi baru yang langsung closed (fallback)
        const session = await prisma.customerSessionHistory.create({
          data: {
            tenantId: router.tenantId,
            customerId: customer.id,
            routerId: router.id,
            sessionId,
            ipAddress: ip || customer.ipAddress,
            macAddress: mac || customer.macAddress,
            connectedAt: new Date(Date.now() - 5000), // Anggap berjalan 5 detik
            disconnectedAt: new Date(),
            terminateCause: terminateCause || 'disconnected_without_onup'
          }
        });
        return NextResponse.json({ success: true, message: 'Session disconnected (no active session found, created backup log)', data: session });
      }
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('Webhook Session Error:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error.message },
      { status: 500 }
    );
  }
}
