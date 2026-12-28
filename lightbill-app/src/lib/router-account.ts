/**
 * Keeps a customer's PPPoE account on the router in step with the database.
 * One rule for every path (edit form, isolation, reactivation, router sync):
 * active = package profile, isolated = "isolir" profile and still enabled so
 * the customer reaches the payment page, inactive = disabled.
 */
import type { Customer, Package, Router } from '@prisma/client';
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

/** Customers without an account on the router: no username, or voucher buyers. */
const hasNoAccount = (c: RouterCustomer) => !c.pppoeUser || !c.router || c.pppoeUser.startsWith(HOTSPOT_USER_PREFIX);

/**
 * Apply the customer's current state on the router and drop the running
 * session so it takes effect. RADIUS routers hold no accounts: there the next
 * login already gets the new state, so only the session is dropped.
 * `create` also sends the password and adds the account when it is missing.
 */
export async function pushAccount(c: RouterCustomer, opts: { create?: boolean } = {}): Promise<PushResult> {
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
    await client.removePPPoEActiveConnection(username).catch(() => {});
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
    await client.removePPPoEActiveConnection(c.pppoeUser!).catch(() => {});
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
