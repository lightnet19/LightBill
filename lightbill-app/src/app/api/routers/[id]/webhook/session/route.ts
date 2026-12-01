import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { isIPv4 } from 'net';
import { safeEqual } from '@/lib/payment/verify';

export const revalidate = 0;

/** Session rows contain BigInt byte counters, which JSON cannot encode. */
function summarize(session: { id: string; ipAddress: string | null; macAddress: string | null; connectedAt: Date; disconnectedAt: Date | null }) {
  return {
    id: session.id,
    ipAddress: session.ipAddress,
    macAddress: session.macAddress,
    connectedAt: session.connectedAt,
    disconnectedAt: session.disconnectedAt,
  };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: routerId } = await params;
    
    // 1. Verifikasi Router + token (router.syncToken, dibuat lewat Setup Guide)
    const { searchParams } = new URL(request.url);
    const auth = request.headers.get('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : searchParams.get('token');
    const router = await prisma.router.findUnique({
      where: { id: routerId }
    });

    if (!router || !router.syncToken || !safeEqual(token, router.syncToken)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Parse Payload (Mendukung JSON dan Form URL-Encoded)
    let body: Record<string, string> = {};
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      body = (await request.json().catch(() => ({}))) as Record<string, string>;
    } else {
      // Fallback ke Form Data atau URLSearchParams
      const text = await request.text();
      body = Object.fromEntries(new URLSearchParams(text).entries());
    }

    // Ambil parameter dari body atau query string (fallback)
    const pick = (...keys: string[]) => {
      for (const k of keys) {
        const v = body[k] ?? searchParams.get(k);
        if (typeof v === 'string' && v !== '') return v.trim();
      }
      return '';
    };
    const action = pick('action').toLowerCase(); // 'up' | 'down'
    const username = pick('username', 'user');
    const ipRaw = pick('ip', 'address');
    const macRaw = pick('mac', 'callerId');
    const sessionId = pick('sessionId', 'session').slice(0, 64) || null;
    const terminateCause = pick('terminateCause', 'cause').slice(0, 64) || 'user request';

    if (!['up', 'down'].includes(action) || !username || username.length > 64) {
      return NextResponse.json(
        { error: 'Missing or invalid parameters: action (up|down) and username/user' },
        { status: 400 }
      );
    }
    const ip = isIPv4(ipRaw) ? ipRaw : '';
    const mac = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/.test(macRaw) ? macRaw : '';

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

      return NextResponse.json({ success: true, message: 'Session connected', data: summarize(session) });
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
        return NextResponse.json({ success: true, message: 'Session disconnected', data: summarize(session) });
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
        return NextResponse.json({ success: true, message: 'Session disconnected (no active session found, created backup log)', data: summarize(session) });
      }
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('Webhook Session Error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
