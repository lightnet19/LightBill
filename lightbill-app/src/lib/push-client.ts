/** Turning notifications on and off for the browser in hand. */
import { apiFetch } from '@/lib/api';

export type PushState = 'unsupported' | 'denied' | 'off' | 'on';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function current(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function register(subscription: PushSubscription): Promise<void> {
  const res = await apiFetch('/api/push', { method: 'POST', body: JSON.stringify({ subscription: subscription.toJSON() }) });
  if (!res.ok) throw new Error((await res.json()).error || 'Gagal menyimpan.');
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const subscription = await current();
  if (!subscription) return 'off';
  await register(subscription); // the account signed in now is the one to notify
  return 'on';
}

export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'denied' : 'off';
  const { publicKey } = await (await apiFetch('/api/push')).json();
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  await register(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
  return 'on';
}

/** Also run on sign-out, so a shared phone stops receiving this person's notifications. */
export async function disablePush(): Promise<void> {
  if (!supported()) return;
  const subscription = await current();
  if (!subscription) return;
  await apiFetch('/api/push', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) });
  await subscription.unsubscribe();
}
