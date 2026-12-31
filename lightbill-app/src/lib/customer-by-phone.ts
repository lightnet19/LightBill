/**
 * The customer behind a WhatsApp number. The whole number must match: comparing
 * only the last digits can hand one customer's bill to somebody else.
 */
import prisma from '@/lib/prisma';
import { normalizePhone } from '@/lib/phone-format';
import { tenantLocale } from '@/lib/tenant-zone';
import { HOTSPOT_USER_PREFIX } from '@/lib/hotspot-customer';

/** `number` is what WhatsApp reports: digits, always with the country code. */
export async function findCustomerByPhone(number: string, tenantId: string) {
  const { country } = await tenantLocale(tenantId);
  const canonical = (raw: string) => normalizePhone(raw, country) ?? raw.replace(/\D/g, '');
  // The bot simulator also accepts a local "08…".
  const wanted = canonical(/^[+0]/.test(number) ? number : `+${number}`);
  if (wanted.length < 8) return null;
  const candidates = await prisma.customer.findMany({
    // Stored numbers may contain spaces or dashes, so only narrow down here.
    where: { phone: { contains: wanted.slice(-3) }, tenantId },
    select: { id: true, phone: true, pppoeUser: true, status: true },
    orderBy: { createdAt: 'asc' },
  });
  // A field may hold two numbers ("0812... / 0813...").
  const matches = candidates.filter((c) => (c.phone ?? '').split(/[,;/|]/).some((p) => canonical(p) === wanted));
  // A subscriber who once bought a voucher also has a "hotspot-" record; the subscription wins.
  const rank = (c: (typeof matches)[number]) =>
    (c.pppoeUser?.startsWith(HOTSPOT_USER_PREFIX) ? 2 : 0) + (c.status === 'nonaktif' ? 1 : 0);
  const best = matches.sort((a, b) => rank(a) - rank(b))[0];
  if (!best) return null;
  return prisma.customer.findUnique({ where: { id: best.id }, include: { package: true, tenant: true } });
}
