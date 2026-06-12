import prisma from './prisma';

export const ActivityAction = {
  // Auth
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',

  // Customers
  CREATE_CUSTOMER: 'CREATE_CUSTOMER',
  UPDATE_CUSTOMER: 'UPDATE_CUSTOMER',
  DELETE_CUSTOMER: 'DELETE_CUSTOMER',

  // Invoices & Billing
  CREATE_INVOICE: 'CREATE_INVOICE',
  UPDATE_INVOICE: 'UPDATE_INVOICE',
  DELETE_INVOICE: 'DELETE_INVOICE',
  PAYMENT_SUCCESS: 'PAYMENT_SUCCESS',

  // Routers & Network
  CREATE_ROUTER: 'CREATE_ROUTER',
  UPDATE_ROUTER: 'UPDATE_ROUTER',
  DELETE_ROUTER: 'DELETE_ROUTER',

  // Packages & Vouchers
  CREATE_PACKAGE: 'CREATE_PACKAGE',
  UPDATE_PACKAGE: 'UPDATE_PACKAGE',
  DELETE_PACKAGE: 'DELETE_PACKAGE',
  GENERATE_VOUCHER: 'GENERATE_VOUCHER',

  // System Utility
  SYSTEM_BACKUP: 'SYSTEM_BACKUP',
  SYSTEM_RESTORE: 'SYSTEM_RESTORE',

  // Misc
  OTHER: 'OTHER',
} as const;

export type ActivityActionType = keyof typeof ActivityAction;

interface LogParams {
  tenantId: string;
  action: ActivityActionType;
  detail?: string;
  staffId?: string;
  ip?: string;
}

export async function logActivity(params: LogParams) {
  try {
    await prisma.activityLog.create({
      data: {
        tenantId: params.tenantId,
        action: params.action,
        detail: params.detail,
        staffId: params.staffId,
        ip: params.ip,
      },
    });
  } catch (error) {
    console.error('Failed to write activity log:', error);
  }
}
