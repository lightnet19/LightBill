/** What each route handler reads from its request, taken from its source. */
import fs from 'fs';
import { ROUTE_POLICY, type Method } from '@/lib/route-policy';
import { listRoutes } from '../authz/routes';
import { idOf, TABLES } from './world';

export interface Handler {
  route: string; method: Method; file: string; kind: string;
  fields: string[]; query: string[];
  options: Record<string, string[]>; // values the code compares a field with
  tables: string[]; // tables the file touches, in order of appearance
}

const uniq = <T>(list: T[]) => [...new Set(list)];

export function listHandlers(): Handler[] {
  const out: Handler[] = [];
  for (const { route, file } of listRoutes()) {
    const src = fs.readFileSync(file, 'utf8');
    const starts = [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)];
    starts.forEach((m, i) => {
      const method = m[1] as Method;
      const code = src.slice(m.index, starts[i + 1]?.index);
      const all = src.slice(0, starts[0].index) + code; // helpers above the first handler
      const fields: string[] = [];
      for (const d of all.matchAll(/(?:const|let)\s*\{([^{}=]*(?:=[^{}]*)?)\}\s*(?::[^=]+)?=\s*(?:await\s+)?\(?\s*(?:await\s+)?(?:body|payload|data|input|req(?:uest)?\.json)/g)) {
        for (const part of d[1].split(',')) {
          const name = part.trim().match(/^(\w+)/)?.[1];
          if (name) fields.push(name);
        }
      }
      for (const d of all.matchAll(/\b(?:body|payload|input)\??\.(\w+)/g)) fields.push(d[1]);
      const query = [...all.matchAll(/(?:searchParams|params|sp)\.get\('(\w+)'\)/g)].map((q) => q[1]);
      const options: Record<string, string[]> = {};
      for (const o of all.matchAll(/(\w+)\s*[!=]==\s*'([^']{1,40})'/g)) (options[o[1]] ??= []).push(o[2]);
      if (/switch \((?:body\.)?action\)/.test(all)) for (const o of all.matchAll(/case '([^']+)':/g)) (options.action ??= []).push(o[1]);
      const tables = uniq([...src.matchAll(/(?:prisma|tx|db)\.(\w+)\./g)].map((t) => t[1][0].toUpperCase() + t[1].slice(1))).filter((t) => TABLES.includes(t));
      const policy = ROUTE_POLICY[route]![method]!;
      out.push({ route, method, file, kind: policy.kind, fields: uniq(fields).filter((f) => !['json', 'length', 'then'].includes(f)), query: uniq(query), options, tables });
    });
  }
  return out;
}

const PARAM: Record<string, string> = { oltId: 'OltDevice', ontId: 'OntDevice', batchId: 'VoucherBatch', conversationId: 'ChatConversation', routerId: 'Router', messageId: 'TicketMessage', tenantId: 'Tenant', key: 'ManualPaymentVerification' };
const SEGMENT: Record<string, string> = { customers: 'Customer', 'field-registration': 'CustomerRegistration', consumables: 'ConsumableStock', devices: 'DeviceAsset', routers: 'Router', tickets: 'Ticket', invoice: 'Invoice' };

/** The URL of a route for the rows of one ISP. */
export function urlFor(route: string, side: 'a' | 'b') {
  const params: Record<string, string | string[]> = {};
  const parts = route.split('/');
  const url = parts.map((p, i) => {
    const m = p.match(/^\[(\.\.\.)?(\w+)\]$/);
    if (!m) return p;
    const name = m[2];
    const value = name === 'tenantSlug' ? `rahasia-${side}-Tenant-slug` : name === 'resellerSlug' ? `rahasia-${side}-Mitra-slug` : idOf(PARAM[name] ?? SEGMENT[parts[i - 1]] ?? 'Tenant', side);
    params[name] = m[1] ? [value] : value;
    return value;
  }).join('/');
  return { url, params };
}

const FK: Record<string, string> = {
  customer: 'Customer', invoice: 'Invoice', router: 'Router', package: 'Package', odp: 'Odp', odc: 'Odc', olt: 'OltDevice', ont: 'OntDevice', staff: 'Staff', mitra: 'Mitra', ticket: 'Ticket', device: 'DeviceAsset',
  consumable: 'ConsumableStock', template: 'Template', conversation: 'ChatConversation', transaction: 'MitraTransaction', registration: 'CustomerRegistration', batch: 'VoucherBatch', job: 'TechnicianJob', technician: 'Staff',
  assigned: 'Staff', incident: 'NetworkIncident', verification: 'ManualPaymentVerification', session: 'RadiusSession', profile: 'OltZtpProfile', tenant: 'Tenant', newPackage: 'Package', technicianStaff: 'Staff',
};

/** Fields that only take particular values. */
const KNOWN_FIELDS: Record<string, unknown> = {
  paymentType: 'pascabayar', billingMode: 'FIXED_DATE', billingDayFixed: 5, email: 'uji@contoh.test', sharedUsers: 1, validDays: 30, macLock: false, maxDevices: 1,
  password: 'kata-sandi-uji-1', ponPort: '1/1/1', sn: 'ZTEG12345678', onuId: 5, vlan: 100, vlanId: 100, serviceVlan: 100, referralRewardAmount: 0, referralBonus: 0, enableAdminFee: false, adminFee: 0, adminFeeValue: 0, modules: ['customers'], totalDeduction: 0,
  payrollTicketSlaHours: 24, payrollAttendanceMode: 'IN_ONLY', payrollTaxDeduction: 'MANUAL', port: 8728, coaPort: 3799, apiPort: 8728, authMode: 'local', connectionMode: 'simulation',
  publicPort: '8728', vpnPort: '8728', lnbHost: 'https://contoh.test', host: '192.0.2.7', vendor: 'zte', protocol: 'telnet', connectMode: 'direct', items: [{ sn: 'SN-UJI-1', macAddress: 'AA:BB:CC:DD:EE:02' }],
};

/** A plausible value for a field, so that a call gets past the first checks. */
export function plausible(field: string, h: Handler, side: 'a' | 'b', idTable?: string): unknown {
  if (field in KNOWN_FIELDS) return KNOWN_FIELDS[field];
  if (h.options[field]?.length) return h.options[field][0];
  if (field === 'id') return idOf(idTable ?? h.tables.find((t) => !['ActivityLog', 'Tenant'].includes(t)) ?? 'Tenant', side);
  const one = field.match(/^(.*?)Ids?$/);
  if (one && FK[one[1]]) return field.endsWith('s') ? [idOf(FK[one[1]], side)] : idOf(FK[one[1]], side);
  if (/^ids$|Ids$/.test(field)) return [idOf(h.tables[0] ?? 'Customer', side)];
  if (field === 'idNumber') return '3509010101900001';
  if (/^mac/i.test(field)) return 'AA:BB:CC:DD:EE:01';
  if (/ip(Address)?$/i.test(field)) return '10.9.9.9';
  if (/^billingMode$/.test(field)) return 'FIXED_DATE';
  if (/password|secret|token/i.test(field)) return 'kata-sandi-uji-1';
  if (field === 'speed' || /rateLimit/i.test(field)) return '10M/10M';
  if (/url/i.test(field)) return 'https://contoh.test';
  if (/email/i.test(field)) return 'uji@contoh.test';
  if (/phone4/.test(field)) return '0001';
  if (/phone|target/i.test(field)) return '081277700001';
  if (/period/i.test(field)) return '2026-11';
  if (/^(lat|latitude)$/i.test(field)) return -8.1;
  if (/^(lng|lon|longitude)$/i.test(field)) return 113.7;
  if (/date|until|expiry|At$/i.test(field)) return '2026-12-31';
  if (/^(is|enable|has|use)[A-Z]|enabled|active$/i.test(field)) return true;
  if (/amount|price|qty|quantity|count|port|salary|allowance|months|days|day|rate|threshold|minutes|limit|page|level|cap/i.test(field)) return 1;
  if (/items|consumables|messages|list/i.test(field)) return [];
  return 'uji';
}
