/**
 * Keeps a customer's PPPoE account on the router in step with the database.
 * One rule for every path (edit form, isolation, reactivation, router sync):
 * active = package profile, isolated = "isolir" profile and still enabled so
 * the customer reaches the payment page, inactive = disabled.
 */
import type { Customer, Package, Router } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getRouterClient, type PPPoEInput } from '@/lib/mikrotik';
import { errorMessage } from '@/lib/errors';
import { HOTSPOT_USER_PREFIX } from '@/lib/hotspot-customer';

export type RouterCustomer = Customer & { router: Router | null; package: Pick<Package, 'profileName'> | null };
export interface PushResult { ok: boolean; error?: string }

export function accountState(status: string, profileName?: string | null): { profile: string; disabled: boolean } {
  return {
    profile: status === 'isolir' ? 'isolir' : profileName || 'default',
    disabled: status !== 'active' && status !== 'isolir',
  };
}

/** True when no session of this user is left running (also when there was none). */
const dropSession = (client: ReturnType<typeof getRouterClient>, username: string) =>
  client.removePPPoEActiveConnection(username).catch(() => false);

/** Drop the customer's session so the modem dials in again. False when the router did not do it. */
export async function restartSession(customerId: string): Promise<boolean> {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, include: { router: true } });
  if (!c?.router || !c.pppoeUser) return false;
  try {
    return await dropSession(getRouterClient(c.router), c.pppoeUser);
  } catch {
    return false;
  }
}

/** Customers without an account on the router: no username, or voucher buyers. */
const hasNoAccount = (c: RouterCustomer) => !c.pppoeUser || !c.router || c.pppoeUser.startsWith(HOTSPOT_USER_PREFIX);

/**
 * Apply the customer's current state on the router and drop the running
 * session so it takes effect. RADIUS routers hold no accounts: there the next
 * login already gets the new state, so only the session is dropped.
 * `create` also sends the password and adds the account when it is missing.
 * A change the router did not take (offline, refused) is remembered on the
 * customer and repeated by retryPendingAccounts.
 */
export async function pushAccount(c: RouterCustomer, opts: { create?: boolean } = {}): Promise<PushResult> {
  const result = await applyAccount(c, opts);
  try {
    if (!result.ok) {
      await prisma.customer.updateMany({
        // A waiting "full" change is not reduced to a state change.
        where: { id: c.id, ...(opts.create ? {} : { routerSyncPending: null }) },
        data: { routerSyncPending: opts.create ? 'full' : 'state' },
      });
    } else {
      await prisma.customer.updateMany({
        where: { id: c.id, routerSyncPending: opts.create ? { not: null } : 'state' },
        data: { routerSyncPending: null },
      });
    }
  } catch (err) {
    console.error(`[Router Account] ${c.pppoeUser}: gagal mencatat status sinkronisasi:`, err);
  }
  return result;
}

const RETRY_PER_RUN = 50;

/**
 * Repeat the account changes a router missed, from the customer's state now.
 * Called for a router that just answered a ping. Returns how many succeeded.
 */
export async function retryPendingAccounts(routerId: string): Promise<number> {
  const waiting = await prisma.customer.findMany({
    where: { routerId, routerSyncPending: { not: null } },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: RETRY_PER_RUN,
  });
  const done: string[] = [];
  let tenantId = '', routerName = '';
  for (const { id } of waiting) {
    // Read again: they may have paid, or been isolated, while others were handled.
    const c = await prisma.customer.findUnique({ where: { id }, include: { router: true, package: true } });
    if (!c?.routerSyncPending || c.routerId !== routerId) continue;
    ({ tenantId } = c);
    routerName = c.router?.name ?? '';
    if ((await pushAccount(c, { create: c.routerSyncPending === 'full' })).ok) done.push(c.name);
    // Refused again: move it behind the others so it cannot block them.
    else await prisma.customer.updateMany({ where: { id: c.id }, data: { routerSyncPending: c.routerSyncPending } });
  }
  if (done.length > 0) {
    await prisma.activityLog.create({
      data: {
        tenantId,
        action: 'router_sync_retry',
        detail: `Perubahan akun yang tertunda berhasil diterapkan di router ${routerName} untuk: ${done.join(', ')}`,
      },
    });
  }
  return done.length;
}

async function applyAccount(c: RouterCustomer, opts: { create?: boolean }): Promise<PushResult> {
  if (hasNoAccount(c)) return { ok: true };
  const username = c.pppoeUser!;
  try {
    const client = getRouterClient(c.router!);
    if (c.router!.authMode !== 'radius') {
      const state = accountState(c.status, c.package?.profileName);
      const fields: Partial<PPPoEInput> = opts.create && c.pppoePass ? { ...state, password: c.pppoePass } : state;
      let ok = false;
      let failure = 'Router menolak perubahan akun PPPoE.';
      try {
        ok = await client.updatePPPoESecret(username, fields);
      } catch (err) {
        failure = errorMessage(err);
      }
      if (!ok && opts.create && c.pppoePass) {
        ok = await client.createPPPoESecret({ name: username, password: c.pppoePass, service: 'pppoe', comment: `LNB-${c.name}`, ...state });
      }
      if (!ok) return { ok: false, error: failure };
    }
    // A running session keeps its old speed and access until it is dropped, so
    // a failed disconnect is a change not yet applied (and is retried).
    if (!(await dropSession(client, username))) {
      return { ok: false, error: 'Sesi pelanggan yang sedang tersambung belum terputus.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** Remove the account, e.g. for a deleted customer or a changed username. */
export async function removeAccount(c: RouterCustomer): Promise<PushResult> {
  if (hasNoAccount(c)) return { ok: true };
  try {
    const client = getRouterClient(c.router!);
    if (c.router!.authMode !== 'radius' && !(await client.deletePPPoESecret(c.pppoeUser!))) {
      return { ok: false, error: 'Router menolak penghapusan akun PPPoE.' };
    }
    if (!(await dropSession(client, c.pppoeUser!))) {
      return { ok: false, error: 'Akun dihapus, tetapi sesi yang sedang tersambung belum terputus. Putus manual di router.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
