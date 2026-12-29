import type { Router } from '@prisma/client';
import prisma from './prisma';
import { getRouterClient, type HotspotUserInput, type RouterClient } from './mikrotik';

/** After this many refusals in a row the router is taken to be unreachable. */
const GIVE_UP_AFTER = 3;
/** Longest one router may hold up the retry job. */
const RETRY_BUDGET_MS = 45_000;

/** What the router account needs besides the name and password. */
export type VoucherAccount = Pick<HotspotUserInput, 'profile' | 'comment' | 'limitUptime' | 'limitBytesTotal'>;

/**
 * Value of Voucher.routerPending for a new voucher. Written together with the
 * voucher, so that a crash or an unreachable router cannot lose the account:
 * whatever is still marked is sent again by retryPendingVouchers.
 */
export const pendingFor = (router: Pick<Router, 'authMode'> | null, account: VoucherAccount): string | null =>
  router && router.authMode !== 'radius' ? JSON.stringify(account) : null;

/**
 * Creates voucher accounts on a router and returns how many arrived. A batch
 * can hold hundreds of vouchers and each failed call waits for a timeout, so
 * an unreachable router must not hold the request for the whole batch: the
 * staff member would give up, try again and pay for a second batch.
 */
export async function pushHotspotUsers(client: RouterClient, users: HotspotUserInput[], onCreated?: (name: string) => Promise<unknown>): Promise<number> {
  let created = 0;
  let misses = 0;
  for (const user of users) {
    let ok = false;
    try {
      ok = await client.createHotspotUser(user);
    } catch (err) {
      console.warn('[MikroTik] Gagal membuat user hotspot:', err);
    }
    if (ok) {
      created++;
      misses = 0;
      await onCreated?.(user.name);
    } else if (++misses >= GIVE_UP_AFTER) {
      break;
    }
  }
  return created;
}

/** Send a batch's waiting vouchers to its router. Returns how many still wait. */
export async function pushBatch(router: Router, batchId: string): Promise<number> {
  const waiting = await prisma.voucher.findMany({ where: { batchId, routerPending: { not: null } } });
  if (waiting.length === 0) return 0;
  const sent = (where: object) => prisma.voucher.updateMany({ where: { batchId, ...where }, data: { routerPending: null } });
  if (router.authMode === 'radius') { // switched since: accounts are no longer needed
    await sent({});
    return 0;
  }
  try {
    const created = await pushHotspotUsers(
      getRouterClient(router),
      waiting.map((v) => ({ ...(JSON.parse(v.routerPending!) as VoucherAccount), name: v.username, password: v.password })),
      (username) => sent({ username }),
    );
    return waiting.length - created;
  } catch (err) {
    console.warn(`[MikroTik] Batch voucher ${batchId} belum terkirim ke ${router.name}:`, err);
    return waiting.length;
  }
}

/**
 * First delivery of a new batch. Returns how many vouchers cannot be used yet.
 * A RADIUS router accepts them without an account, so nothing waits there; the
 * account is still offered once, because only it carries a data or time limit.
 */
export async function pushNewBatch(router: Router, batchId: string, account: VoucherAccount, vouchers: { username: string; password: string }[]): Promise<number> {
  if (router.authMode !== 'radius') return pushBatch(router, batchId);
  try {
    await pushHotspotUsers(getRouterClient(router), vouchers.map((v) => ({ ...account, name: v.username, password: v.password })));
  } catch (err) {
    console.warn(`[MikroTik] Batch voucher ${batchId} tidak terkirim ke ${router.name}:`, err);
  }
  return 0;
}

/**
 * Send the vouchers a router missed. Called for a router that just answered a
 * ping. Newest batches first: a batch the router always refuses (a deleted
 * profile) must not keep a voucher that was just paid from arriving.
 */
export async function retryPendingVouchers(router: Router): Promise<void> {
  const until = Date.now() + RETRY_BUDGET_MS;
  const batches = await prisma.voucherBatch.findMany({
    where: { routerId: router.id, vouchers: { some: { routerPending: { not: null } } } },
    select: { id: true, name: true, _count: { select: { vouchers: { where: { routerPending: { not: null } } } } } },
    orderBy: { createdAt: 'desc' },
  });
  for (const batch of batches) {
    if (Date.now() > until) break;
    const arrived = batch._count.vouchers - await pushBatch(router, batch.id);
    if (arrived > 0) {
      await prisma.activityLog.create({
        data: {
          tenantId: router.tenantId,
          action: 'voucher_router_retry',
          detail: `${arrived} voucher tertunda dari batch ${batch.name} berhasil dibuat di router ${router.name}`,
        },
      });
    }
  }
}

/** How many vouchers of each batch are not on the router yet. */
export async function pendingPerBatch(batchIds: string[]): Promise<Map<string, number>> {
  const rows = await prisma.voucher.groupBy({ by: ['batchId'], where: { batchId: { in: batchIds }, routerPending: { not: null } }, _count: true });
  return new Map(rows.map((r) => [r.batchId, r._count]));
}
