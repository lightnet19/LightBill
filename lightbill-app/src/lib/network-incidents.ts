/**
 * Network incidents (gangguan area). Staff record an incident against one
 * router, ODC or ODP; every customer below that target counts as affected.
 * The WhatsApp agent reads this to tell a customer "there is a known outage
 * in your area". Nothing here is guessed: an incident exists only because
 * staff confirmed it, and the automatic detection below only SUGGESTS.
 */
import prisma from '@/lib/prisma';
import { subscriberWhere } from '@/lib/hotspot-customer';

export const INCIDENT_SCOPES = ['router', 'odc', 'odp'] as const;
export type IncidentScope = (typeof INCIDENT_SCOPES)[number];

/** An ODP is suggested when this many ONTs under it report loss of signal... */
export const SUGGEST_MIN_LOS = 3;
/** ...and they are at least this share of the ONTs on that ODP. */
export const SUGGEST_MIN_SHARE = 0.5;

export interface IncidentTarget {
  scope: IncidentScope;
  id: string;
}

/** The `where` that matches an incident aimed at this target. */
export function targetWhere(t: IncidentTarget) {
  return t.scope === 'router' ? { routerId: t.id } : t.scope === 'odc' ? { odcId: t.id } : { odpId: t.id };
}

/** Subscribers below a target (whatever their status); a voucher buyer from last month is not affected. */
export function affectedWhere(tenantId: string, t: IncidentTarget) {
  const below = t.scope === 'router' ? { routerId: t.id } : t.scope === 'odc' ? { odp: { odcId: t.id } } : { odpId: t.id };
  return { ...subscriberWhere, tenantId, ...below };
}

/** Does this ISP own the target? Used before an incident is recorded. */
export async function ownsTarget(tenantId: string, t: IncidentTarget): Promise<boolean> {
  const where = { id: t.id, tenantId };
  const found = t.scope === 'router' ? await prisma.router.findFirst({ where, select: { id: true } })
    : t.scope === 'odc' ? await prisma.odc.findFirst({ where, select: { id: true } })
    : await prisma.odp.findFirst({ where, select: { id: true } });
  return !!found;
}

export async function targetName(tenantId: string, t: IncidentTarget): Promise<string | null> {
  const where = { id: t.id, tenantId };
  const row = t.scope === 'router' ? await prisma.router.findFirst({ where, select: { name: true } })
    : t.scope === 'odc' ? await prisma.odc.findFirst({ where, select: { name: true } })
    : await prisma.odp.findFirst({ where, select: { name: true } });
  return row?.name ?? null;
}

/** Active incidents that cover this customer: their router, their ODP, or the ODC above it. */
export async function activeIncidentsForCustomer(tenantId: string, customerId: string) {
  const c = await prisma.customer.findFirst({
    where: { id: customerId, tenantId },
    select: { routerId: true, odpId: true, odp: { select: { odcId: true } } },
  });
  if (!c) return [];
  const targets = [
    { routerId: c.routerId },
    ...(c.odpId ? [{ odpId: c.odpId }] : []),
    ...(c.odp?.odcId ? [{ odcId: c.odp.odcId }] : []),
  ];
  return prisma.networkIncident.findMany({
    where: { tenantId, status: 'active', OR: targets },
    orderBy: { startedAt: 'asc' },
    include: { router: { select: { name: true } }, odc: { select: { name: true } }, odp: { select: { name: true } } },
  });
}

export interface IncidentSuggestion {
  scope: IncidentScope;
  targetId: string;
  targetName: string;
  title: string;
  reason: string;
  affected: number;
}

/**
 * Likely outages staff may want to record: a router that stopped answering
 * pings, or an ODP where most ONTs lost signal. Targets that already have an
 * active incident are left out. These are suggestions, never recorded alone.
 */
export async function suggestIncidents(tenantId: string): Promise<IncidentSuggestion[]> {
  const active = await prisma.networkIncident.findMany({ where: { tenantId, status: 'active' }, select: { routerId: true, odcId: true, odpId: true } });
  const covered = new Set(active.flatMap((i) => [i.routerId && `router:${i.routerId}`, i.odcId && `odc:${i.odcId}`, i.odpId && `odp:${i.odpId}`].filter(Boolean) as string[]));
  const out: IncidentSuggestion[] = [];

  const routers = await prisma.router.findMany({
    where: { tenantId, isOnline: false, lastCheck: { not: null } },
    select: { id: true, name: true, _count: { select: { customers: { where: subscriberWhere } } } },
  });
  for (const r of routers) {
    if (covered.has(`router:${r.id}`) || r._count.customers === 0) continue;
    out.push({ scope: 'router', targetId: r.id, targetName: r.name, title: `Router ${r.name} tidak merespons`, reason: 'Router tidak menjawab pemeriksaan berkala.', affected: r._count.customers });
  }

  const onts = await prisma.ontDevice.findMany({
    where: { olt: { tenantId }, customer: { odpId: { not: null } } },
    select: { status: true, customer: { select: { odpId: true, odp: { select: { name: true } } } } },
  });
  const byOdp = new Map<string, { name: string; total: number; los: number }>();
  for (const o of onts) {
    const id = o.customer!.odpId!;
    const e = byOdp.get(id) ?? { name: o.customer!.odp?.name ?? id, total: 0, los: 0 };
    e.total++;
    if (o.status === 'los') e.los++;
    byOdp.set(id, e);
  }
  for (const [id, e] of byOdp) {
    if (covered.has(`odp:${id}`) || e.los < SUGGEST_MIN_LOS || e.los / e.total < SUGGEST_MIN_SHARE) continue;
    out.push({ scope: 'odp', targetId: id, targetName: e.name, title: `Gangguan di ODP ${e.name}`, reason: `${e.los} dari ${e.total} ONT di ODP ini kehilangan sinyal (LOS).`, affected: e.total });
  }
  return out;
}
