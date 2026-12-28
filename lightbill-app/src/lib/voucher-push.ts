import type { HotspotUserInput, RouterClient } from './mikrotik';

/** After this many refusals in a row the router is taken to be unreachable. */
const GIVE_UP_AFTER = 3;

/**
 * Creates voucher accounts on a router and returns how many arrived. A batch
 * can hold hundreds of vouchers and each failed call waits for a timeout, so
 * an unreachable router must not hold the request for the whole batch: the
 * staff member would give up, try again and pay for a second batch.
 */
export async function pushHotspotUsers(client: RouterClient, users: HotspotUserInput[]): Promise<number> {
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
    } else if (++misses >= GIVE_UP_AFTER) {
      break;
    }
  }
  return created;
}
