/**
 * Role-based permission model.
 *
 * This module is imported by both server routes and client components
 * (dashboard navigation), so it must stay free of server-only imports.
 * Rationale for each grant: docs/SECURITY_REMEDIATION_PLAN.md, appendix A.
 */
export enum Action {
  // Settings
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',
  MANAGE_PAYMENT_SETTINGS = 'MANAGE_PAYMENT_SETTINGS',

  // Staff & HR
  VIEW_STAFF = 'VIEW_STAFF',
  MANAGE_STAFF = 'MANAGE_STAFF',
  MANAGE_PAYROLL = 'MANAGE_PAYROLL',
  RECORD_ATTENDANCE = 'RECORD_ATTENDANCE',
  VIEW_ALL_ATTENDANCE = 'VIEW_ALL_ATTENDANCE',

  // Customers
  VIEW_CUSTOMERS = 'VIEW_CUSTOMERS',
  MANAGE_CUSTOMERS = 'MANAGE_CUSTOMERS',
  VIEW_CUSTOMER_SECRETS = 'VIEW_CUSTOMER_SECRETS',
  SUBMIT_REGISTRATION = 'SUBMIT_REGISTRATION',
  APPROVE_REGISTRATION = 'APPROVE_REGISTRATION',

  // Billing & finance
  VIEW_BILLING = 'VIEW_BILLING',
  MANAGE_BILLING = 'MANAGE_BILLING',
  /** Take a customer's money and record it (counter or field). */
  COLLECT_PAYMENTS = 'COLLECT_PAYMENTS',
  VERIFY_PAYMENTS = 'VERIFY_PAYMENTS',
  VIEW_FINANCIALS = 'VIEW_FINANCIALS',
  MANAGE_EXPENSES = 'MANAGE_EXPENSES',
  VIEW_ANALYTICS = 'VIEW_ANALYTICS',

  // Network & infrastructure
  VIEW_NETWORK = 'VIEW_NETWORK',
  MANAGE_NETWORK = 'MANAGE_NETWORK',
  MONITOR_NETWORK = 'MONITOR_NETWORK',
  VIEW_DEVICE_CREDENTIALS = 'VIEW_DEVICE_CREDENTIALS',

  // Hotspot & partners
  MANAGE_HOTSPOT = 'MANAGE_HOTSPOT',
  MANAGE_MITRA = 'MANAGE_MITRA',

  // Helpdesk & field work
  VIEW_TICKETS = 'VIEW_TICKETS',
  MANAGE_TICKETS = 'MANAGE_TICKETS',
  VIEW_JOBS = 'VIEW_JOBS',
  MANAGE_JOBS = 'MANAGE_JOBS',

  // Communication
  USE_LIVECHAT = 'USE_LIVECHAT',
  SEND_MESSAGES = 'SEND_MESSAGES',
  MANAGE_MESSAGING = 'MANAGE_MESSAGING',

  // Inventory
  VIEW_INVENTORY = 'VIEW_INVENTORY',
  MANAGE_INVENTORY = 'MANAGE_INVENTORY',
  USE_INVENTORY = 'USE_INVENTORY',

  // Audit & data
  VIEW_LOGS = 'VIEW_LOGS',
  EXPORT_BACKUP = 'EXPORT_BACKUP',
  RESTORE_BACKUP = 'RESTORE_BACKUP',

  // Reseller portal
  ACCESS_RESELLER_PORTAL = 'ACCESS_RESELLER_PORTAL',
}

export const STAFF_ROLES = ['owner', 'admin', 'noc', 'kasir', 'teknisi', 'kolektor'] as const;
export const ALL_ROLES = [...STAFF_ROLES, 'reseller'] as const;
export type Role = (typeof ALL_ROLES)[number];

/** Higher rank may manage accounts of lower or equal rank (see staff API). */
export const ROLE_RANK: Record<Role, number> = {
  owner: 5,
  admin: 4,
  noc: 3,
  kasir: 3,
  teknisi: 2,
  kolektor: 2,
  reseller: 1,
};

const OWNER_ONLY: Action[] = [
  Action.MANAGE_PAYMENT_SETTINGS,
  Action.RESTORE_BACKUP,
];

const RESELLER_ONLY: Action[] = [Action.ACCESS_RESELLER_PORTAL];

const ADMIN: Action[] = Object.values(Action).filter((a) => !OWNER_ONLY.includes(a) && !RESELLER_ONLY.includes(a)
);

export const ROLE_PERMISSIONS: Record<Role, Action[]> = {
  // Owner has every staff permission; the reseller portal is not a staff function.
  owner: Object.values(Action).filter((a) => !RESELLER_ONLY.includes(a)),
  admin: ADMIN,
  noc: [
    Action.VIEW_STAFF,
    Action.RECORD_ATTENDANCE,
    Action.VIEW_CUSTOMERS,
    Action.VIEW_CUSTOMER_SECRETS,
    Action.VIEW_NETWORK,
    Action.MANAGE_NETWORK,
    Action.MONITOR_NETWORK,
    Action.VIEW_TICKETS,
    Action.MANAGE_TICKETS,
    Action.VIEW_JOBS,
    Action.MANAGE_JOBS,
    Action.USE_LIVECHAT,
    Action.VIEW_INVENTORY,
    Action.MANAGE_INVENTORY,
    Action.USE_INVENTORY,
    Action.VIEW_LOGS,
  ],
  kasir: [
    Action.RECORD_ATTENDANCE,
    Action.VIEW_CUSTOMERS,
    Action.MANAGE_CUSTOMERS,
    Action.VIEW_BILLING,
    Action.MANAGE_BILLING,
    Action.COLLECT_PAYMENTS,
    Action.VERIFY_PAYMENTS,
    Action.VIEW_FINANCIALS,
    Action.MANAGE_EXPENSES,
    Action.VIEW_ANALYTICS,
    Action.MANAGE_HOTSPOT,
    Action.MANAGE_MITRA,
    Action.VIEW_TICKETS,
    Action.MANAGE_TICKETS,
    Action.USE_LIVECHAT,
    Action.SEND_MESSAGES,
    Action.VIEW_INVENTORY,
  ],
  teknisi: [
    Action.RECORD_ATTENDANCE,
    Action.VIEW_CUSTOMERS,
    Action.VIEW_CUSTOMER_SECRETS,
    Action.SUBMIT_REGISTRATION,
    Action.VIEW_NETWORK,
    Action.MONITOR_NETWORK,
    Action.VIEW_TICKETS,
    Action.MANAGE_TICKETS,
    Action.VIEW_JOBS,
    Action.VIEW_INVENTORY,
    Action.USE_INVENTORY,
  ],
  kolektor: [
    Action.RECORD_ATTENDANCE,
    Action.VIEW_CUSTOMERS,
    Action.COLLECT_PAYMENTS,
  ],
  reseller: [Action.ACCESS_RESELLER_PORTAL],
};

export interface PermissionSubject {
  role?: string | null;
  /** Optional explicit permission list (e.g. AI agent API key). Intersected with the role. */
  permissions?: Action[] | null;
}

export function can(subject: string | PermissionSubject | undefined | null, action: Action): boolean {
  if (!subject) return false;
  const role = typeof subject === 'string' ? subject : subject.role;
  if (!role) return false;
  const granted = ROLE_PERMISSIONS[role.toLowerCase() as Role];
  if (!granted || !granted.includes(action)) return false;
  if (typeof subject !== 'string' && Array.isArray(subject.permissions)) {
    return subject.permissions.includes(action);
  }
  return true;
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ALL_ROLES as readonly string[]).includes(value);
}
