import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
import { serverError } from '@/lib/http';
import { pushKeys, validPushEndpoint } from '@/lib/push';

const MAX_DEVICES = 10;

export async function GET(request: Request) {
  try {
    const guard = await requireAnyStaff(request);
    if (!guard.ok) return guard.response;
    return NextResponse.json({ success: true, publicKey: (await pushKeys(guard.user.tenantId)).publicKey });
  } catch (error) {
    return serverError(error, 'api/push');
  }
}

/** This device wants the notifications of the person signed in on it. */
export async function POST(request: Request) {
  try {
    const guard = await requireAnyStaff(request);
    if (!guard.ok) return guard.response;
    const { subscription } = await request.json();
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;
    const key = /^[A-Za-z0-9_=-]{10,200}$/;
    if (!validPushEndpoint(endpoint) || typeof p256dh !== 'string' || !key.test(p256dh) || typeof auth !== 'string' || !key.test(auth)) {
      return NextResponse.json({ success: false, error: 'Perangkat ini tidak bisa didaftarkan untuk notifikasi.' }, { status: 400 });
    }
    const mine = { tenantId: guard.user.tenantId, staffId: guard.user.id, p256dh, auth };
    // A shared phone passes to whoever signed in last.
    await prisma.pushSubscription.upsert({ where: { endpoint }, update: mine, create: { endpoint, ...mine } });
    const extra = await prisma.pushSubscription.findMany({ where: { staffId: guard.user.id }, orderBy: { createdAt: 'desc' }, skip: MAX_DEVICES, select: { id: true } });
    if (extra.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverError(error, 'api/push');
  }
}

export async function DELETE(request: Request) {
  try {
    const guard = await requireAnyStaff(request);
    if (!guard.ok) return guard.response;
    const { endpoint } = await request.json();
    if (typeof endpoint === 'string') await prisma.pushSubscription.deleteMany({ where: { endpoint, staffId: guard.user.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverError(error, 'api/push');
  }
}
