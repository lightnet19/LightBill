/**
 * Web Push to the phones and browsers of staff who allowed it. Nothing to set
 * up: each ISP's signing keys are made on first use.
 */
import webpush from 'web-push';
import prisma from '@/lib/prisma';
import { getServerBaseUrl } from '@/lib/server-url';

export interface PushMessage { title: string; body: string; url: string; tag?: string }

/** The browsers' push services. Anything else would let a staff account make the server call any address. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];

export function validPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const KEYS = { vapidPublicKey: true, vapidPrivateKey: true, lnbServerUrl: true } as const;

export async function pushKeys(tenantId: string) {
  const read = () => prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: KEYS });
  let tenant = await read();
  if (!tenant.vapidPublicKey || !tenant.vapidPrivateKey) {
    const keys = webpush.generateVAPIDKeys();
    // Two first visits at once: one pair wins, and both read it.
    await prisma.tenant.updateMany({ where: { id: tenantId, vapidPublicKey: null }, data: { vapidPublicKey: keys.publicKey, vapidPrivateKey: keys.privateKey } });
    tenant = await read();
  }
  const base = getServerBaseUrl(null, tenant);
  return {
    publicKey: tenant.vapidPublicKey!,
    privateKey: tenant.vapidPrivateKey!,
    // Push services ask for a contact; they refuse localhost.
    subject: base.startsWith('https://') && !base.includes('localhost') ? base : 'https://github.com/lightnet19/LightBill',
  };
}

/** To every device of these staff. Returns how many accepted it; dead devices are forgotten. */
export async function pushToStaff(tenantId: string, who: { roles: string[] } | { staffId: string }, message: PushMessage): Promise<number> {
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { tenantId, staff: { isActive: true, ...('roles' in who ? { role: { in: who.roles } } : { id: who.staffId }) } },
  });
  if (!subscriptions.length) return 0;
  const { publicKey, privateKey, subject } = await pushKeys(tenantId);
  const results = await Promise.all(subscriptions.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(message),
        { vapidDetails: { subject, publicKey, privateKey }, TTL: 12 * 60 * 60, urgency: 'high', timeout: 10_000 },
      );
      return 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await prisma.pushSubscription.deleteMany({ where: { id: s.id } });
      else console.error('[Push]', status ?? err);
      return 0;
    }
  }));
  return results.reduce<number>((a, b) => a + b, 0);
}
