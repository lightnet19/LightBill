/**
 * Two ISPs ("a" and "b") with a row in every table, for audits that go over
 * every route. Built from the database schema itself, so a new table or
 * column takes part without being listed here.
 */
import Database from 'better-sqlite3';
import { TEST_DB_PATH } from '../setup/constants';

type Row = Record<string, unknown>;
type Side = 'a' | 'b';

const db = new Database(TEST_DB_PATH);
db.pragma('foreign_keys = OFF');
db.pragma('busy_timeout = 5000');

export const TABLES = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%'").all() as { name: string }[]).map((t) => t.name);
const SHARED = new Set(['RateLimitBucket', 'CronLock', 'CronLog']); // not owned by an ISP

export const idOf = (table: string, side: Side) => `aud-${side}-${table}`;

/** Values the rest of the application would have written. */
const KNOWN: Record<string, Row> = {
  Tenant: { paymentGateway: 'simulator', isActive: 1 },
  Staff: { role: 'owner', isActive: 1, totpEnabled: 0, tokenVersion: 0 },
  Router: { host: '192.0.2.9', connectionMode: 'simulation', authMode: 'local', isActive: 1 },
  Package: { speed: '10M/10M', price: 100000, profileName: 'default', type: 'pppoe', validDays: 30, isActive: 1 },
  Customer: { status: 'active', phone: '081277700001', billingMode: 'FIXED_DATE', billingDayFixed: 1, paymentType: 'pascabayar', clientTokenVersion: 0, suspensions: null, gracePeriodUntil: null, suspendType: null },
  Invoice: { status: 'terbit', period: '2026-11', periodKey: '2026-11', amount: 100000, totalAmount: 100000, paidAt: null, paidAmount: null },
  Ticket: { status: 'open', priority: 'normal', category: 'GANGGUAN' },
  Mitra: { balance: 1000000, commissionRate: 0.1, isActive: 1 },
  MitraTransaction: { type: 'deposit', status: 'pending', amount: 50000 },
  ManualPaymentVerification: { status: 'pending', amount: 100000 },
  CustomerRegistration: { status: 'pending', billingMode: 'FIXED_DATE', billingDayFixed: 1, paymentType: 'pascabayar', odpPort: null },
  ChatConversation: { status: 'waiting_staff', channel: 'portal' },
  ChatMessage: { senderType: 'client' },
  PaymentTransaction: { status: 'pending', amount: 100000 },
  DeviceAsset: { status: 'AVAILABLE', category: 'ONT' },
  Payroll: { period: '2026-11', status: 'DRAFT' },
  TechnicianJob: { status: 'pending' },
  Attendance: { type: 'in' },
  OltDevice: { vendor: 'zte', protocol: 'telnet', host: '192.0.2.8', port: 23 },
  OntDevice: { ponPort: '1/1/1', onuId: 1, status: 'online' },
  OltZtpProfile: { ponPort: 'ALL' },
  NetworkIncident: { scope: 'router', status: 'active' },
  Voucher: { status: 'unused' },
};

interface Column { name: string; type: string; notnull: number; dflt_value: string | null; pk: number }

export const photoKey = (side: Side) => `2026/01/00000000-0000-4000-8000-00000000000${side === 'a' ? 'a' : 'b'}.jpg`;

function rowFor(table: string, side: Side): Row {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Column[];
  const parents = new Map((db.prepare(`PRAGMA foreign_key_list("${table}")`).all() as { from: string; table: string }[]).map((f) => [f.from, f.table]));
  const row: Row = {};
  for (const c of columns) {
    // A stored photo, so that the route serving it is really exercised.
    const known = c.name === 'photoKey' ? photoKey(side) : KNOWN[table]?.[c.name];
    if (known !== undefined) row[c.name] = known;
    else if (c.pk) row[c.name] = idOf(table, side);
    else if (parents.has(c.name)) {
      const parent = parents.get(c.name)!;
      row[c.name] = parent === table ? null : idOf(parent, side);
    } else if (c.name === 'tenantId') row[c.name] = idOf('Tenant', side);
    else if (c.dflt_value !== null) continue;
    else if (/DATETIME/i.test(c.type)) row[c.name] = '2026-12-20T05:00:00.000+00:00';
    else if (/INT|REAL|FLOAT|DOUBLE|BOOL/i.test(c.type)) row[c.name] = 1;
    else if (c.name === 'country') row[c.name] = 'ID';
    else if (c.name === 'currency') row[c.name] = 'IDR';
    else if (c.name === 'timezone') row[c.name] = 'Asia/Jakarta'; // validated when it is set
    else row[c.name] = `rahasia-${side}-${table}-${c.name}`;
  }
  return row;
}

function insert(table: string, row: Row) {
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row));
}

const clean = db.transaction(() => { for (const t of TABLES) db.prepare(`DELETE FROM "${t}"`).run(); });
const put = db.transaction((world: Record<string, Row[]>) => { for (const t of TABLES) for (const r of world[t]) insert(t, r); });

export function dump(): Record<string, Row[]> {
  return Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all() as Row[]]));
}

const original = dump(); // what the other test files work with
let world: Record<string, Row[]> | null = null;

/** Put the two ISPs, and nothing else, in the database. */
export function resetWorld() {
  if (!world) {
    world = Object.fromEntries(TABLES.map((t) => {
      if (SHARED.has(t)) return [t, []];
      const [a, b] = [rowFor(t, 'a'), rowFor(t, 'b')];
      return [t, [a, b]];
    }));
  }
  clean();
  put(world);
}

export function restoreOriginal() { clean(); put(original); db.close(); }

/** The mitra portal looks at the role of the account itself. */
export const setStaffRole = (role: string) => { db.prepare('UPDATE "Staff" SET role = ?').run(role); };

/** Forget rate limits, so that every call is judged by itself. */
export const clearLimits = () => { db.prepare('DELETE FROM "RateLimitBucket"').run(); };
