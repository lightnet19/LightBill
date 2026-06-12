export enum Action {
  // Staff & HR
  MANAGE_STAFF = 'MANAGE_STAFF',
  VIEW_STAFF = 'VIEW_STAFF',
  MANAGE_PAYROLL = 'MANAGE_PAYROLL',

  // Customers
  MANAGE_CUSTOMERS = 'MANAGE_CUSTOMERS',
  VIEW_CUSTOMERS = 'VIEW_CUSTOMERS',

  // Billing & Finance
  MANAGE_BILLING = 'MANAGE_BILLING',
  VIEW_BILLING = 'VIEW_BILLING',
  VERIFY_PAYMENTS = 'VERIFY_PAYMENTS',
  VIEW_FINANCIALS = 'VIEW_FINANCIALS',

  // Network & Infrastructure
  MANAGE_NETWORK = 'MANAGE_NETWORK', // Routers, OLT, Packages
  VIEW_NETWORK = 'VIEW_NETWORK',
  MONITOR_NETWORK = 'MONITOR_NETWORK',

  // Helpdesk & Tickets
  MANAGE_TICKETS = 'MANAGE_TICKETS',
  VIEW_TICKETS = 'VIEW_TICKETS',

  // Inventory
  MANAGE_INVENTORY = 'MANAGE_INVENTORY',
  VIEW_INVENTORY = 'VIEW_INVENTORY',

  // Tenant Settings
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',

  // Reseller
  ACCESS_RESELLER_PORTAL = 'ACCESS_RESELLER_PORTAL',
}

export const ROLE_PERMISSIONS: Record<string, Action[]> = {
  owner: Object.values(Action), // Owner has full access
  admin: [
    Action.MANAGE_STAFF,
    Action.VIEW_STAFF,
    Action.MANAGE_PAYROLL,
    Action.MANAGE_CUSTOMERS,
    Action.VIEW_CUSTOMERS,
    Action.MANAGE_BILLING,
    Action.VIEW_BILLING,
    Action.VERIFY_PAYMENTS,
    Action.VIEW_FINANCIALS,
    Action.MANAGE_NETWORK,
    Action.VIEW_NETWORK,
    Action.MONITOR_NETWORK,
    Action.MANAGE_TICKETS,
    Action.VIEW_TICKETS,
    Action.MANAGE_INVENTORY,
    Action.VIEW_INVENTORY,
    Action.MANAGE_SETTINGS,
  ],
  noc: [
    Action.VIEW_STAFF,
    Action.VIEW_CUSTOMERS,
    Action.VIEW_NETWORK,
    Action.MANAGE_NETWORK,
    Action.MONITOR_NETWORK,
    Action.MANAGE_TICKETS,
    Action.VIEW_TICKETS,
    Action.MANAGE_INVENTORY,
    Action.VIEW_INVENTORY,
  ],
  kasir: [
    Action.VIEW_CUSTOMERS,
    Action.MANAGE_CUSTOMERS, // Boleh register/edit customer di kasir
    Action.VIEW_BILLING,
    Action.MANAGE_BILLING,
    Action.VERIFY_PAYMENTS,
    Action.VIEW_FINANCIALS,
    Action.VIEW_TICKETS,
    Action.MANAGE_TICKETS,
    Action.VIEW_INVENTORY,
  ],
  teknisi: [
    Action.VIEW_CUSTOMERS,
    Action.VIEW_TICKETS,
    Action.MANAGE_TICKETS, // Mengupdate tiket / job order
    Action.VIEW_INVENTORY,
    Action.MANAGE_INVENTORY, // Menggunakan barang / handover aset
  ],
  reseller: [
    Action.ACCESS_RESELLER_PORTAL,
  ],
};

export function can(role: string | undefined, action: Action): boolean {
  if (!role) return false;
  const permissions = ROLE_PERMISSIONS[role.toLowerCase()];
  if (!permissions) return false;
  return permissions.includes(action);
}
