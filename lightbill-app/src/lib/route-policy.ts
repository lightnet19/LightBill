/**
 * Authorization policy for every API route (single source of truth).
 *
 * Each route handler enforces its policy itself (requireStaff / requireClient /
 * verifyCronRequest / machine secrets). This table documents the intended
 * policy and drives the tests in test/authz/, which fail when a handler is
 * added without an entry here or when a handler does not enforce its entry.
 *
 * Kinds:
 *   staff     - logged-in staff member holding `action`
 *   staffAnyOf - logged-in staff member holding at least one of `actions`
 *   anyStaff  - any logged-in staff member (results scoped to the caller)
 *   reseller  - logged-in reseller (partner portal)
 *   client    - customer portal session
 *   cron      - CRON_SECRET
 *   machine   - external system authenticated by its own secret/signature
 *               (payment gateways, RADIUS, routers, Telegram)
 *   token     - endpoint validates the presented token itself (refresh)
 *   public    - no authentication (rate limited where relevant)
 */
import { Action } from '@/lib/permissions';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type RoutePolicy =
  | { kind: 'staff'; action: Action }
  | { kind: 'staffAnyOf'; actions: Action[] }
  | { kind: 'anyStaff' | 'reseller' | 'client' | 'cron' | 'machine' | 'token' | 'public' };

export const ROUTE_POLICY: Record<string, Partial<Record<Method, RoutePolicy>>> = {
  '/api/analytics/churn': { GET: { kind: 'staff', action: Action.VIEW_ANALYTICS }, POST: { kind: 'staff', action: Action.VIEW_ANALYTICS } },
  '/api/analytics/forecasting': { GET: { kind: 'staff', action: Action.VIEW_ANALYTICS } },
  '/api/analytics/settings': { GET: { kind: 'staff', action: Action.MANAGE_SETTINGS }, PUT: { kind: 'staff', action: Action.MANAGE_SETTINGS } },
  '/api/attendance': { GET: { kind: 'staff', action: Action.RECORD_ATTENDANCE }, POST: { kind: 'staff', action: Action.RECORD_ATTENDANCE } },
  '/api/auth/login': { POST: { kind: 'public' } },
  '/api/auth/logout': { POST: { kind: 'public' } },
  '/api/auth/refresh': { POST: { kind: 'token' } },
  '/api/backup/export': { POST: { kind: 'staff', action: Action.EXPORT_BACKUP } },
  '/api/backup/logs': { GET: { kind: 'staff', action: Action.EXPORT_BACKUP } },
  '/api/backup/restore': { POST: { kind: 'staff', action: Action.RESTORE_BACKUP } },
  '/api/changelog': { GET: { kind: 'public' } },
  '/api/chat/[conversationId]': { GET: { kind: 'staff', action: Action.USE_LIVECHAT }, POST: { kind: 'staff', action: Action.USE_LIVECHAT }, PUT: { kind: 'staff', action: Action.USE_LIVECHAT } },
  '/api/chat': { GET: { kind: 'staff', action: Action.USE_LIVECHAT }, POST: { kind: 'staff', action: Action.USE_LIVECHAT } },
  '/api/chat/unread': { GET: { kind: 'staff', action: Action.USE_LIVECHAT } },
  '/api/client/auth': { POST: { kind: 'public' } },
  '/api/client/chat': { GET: { kind: 'client' }, POST: { kind: 'client' } },
  '/api/client/dashboard': { GET: { kind: 'client' } },
  '/api/client/payment/checkout': { POST: { kind: 'client' } },
  '/api/client/payment/verify': { POST: { kind: 'client' } },
  '/api/client/profile': { PUT: { kind: 'client' } },
  '/api/client/referral': { GET: { kind: 'client' } },
  '/api/client/telegram-pairing': { GET: { kind: 'client' }, POST: { kind: 'client' } },
  '/api/client/tickets/[id]/messages': { POST: { kind: 'client' } },
  '/api/client/tickets': { POST: { kind: 'client' } },
  '/api/client/traffic': { GET: { kind: 'client' } },
  '/api/client/usage': { GET: { kind: 'client' } },
  '/api/cron/bandwidth': { GET: { kind: 'cron' }, POST: { kind: 'cron' } },
  '/api/cron/invoices': { GET: { kind: 'cron' }, POST: { kind: 'cron' } },
  '/api/cron/network-ping': { GET: { kind: 'cron' }, POST: { kind: 'cron' } },
  '/api/cron/olt-ztp': { GET: { kind: 'cron' }, POST: { kind: 'cron' } },
  '/api/cron/ont-health': { GET: { kind: 'cron' }, POST: { kind: 'cron' } },
  '/api/customers/[id]/sessions': { GET: { kind: 'staff', action: Action.VIEW_CUSTOMERS } },
  '/api/customers/[id]/usage': { GET: { kind: 'staff', action: Action.VIEW_CUSTOMERS } },
  '/api/customers': { GET: { kind: 'staff', action: Action.VIEW_CUSTOMERS }, POST: { kind: 'staff', action: Action.MANAGE_CUSTOMERS }, PUT: { kind: 'staff', action: Action.MANAGE_CUSTOMERS }, DELETE: { kind: 'staff', action: Action.MANAGE_CUSTOMERS } },
  '/api/dashboard': { GET: { kind: 'anyStaff' } },
  '/api/expenses': { GET: { kind: 'staff', action: Action.VIEW_FINANCIALS }, POST: { kind: 'staff', action: Action.MANAGE_EXPENSES } },
  '/api/field-registration/[id]/approve': { POST: { kind: 'staff', action: Action.APPROVE_REGISTRATION } },
  '/api/field-registration/[id]/reject': { POST: { kind: 'staff', action: Action.APPROVE_REGISTRATION } },
  '/api/field-registration': { GET: { kind: 'anyStaff' }, POST: { kind: 'staff', action: Action.SUBMIT_REGISTRATION } },
  '/api/finance/receipts/[...key]': { GET: { kind: 'staffAnyOf', actions: [Action.VERIFY_PAYMENTS, Action.USE_LIVECHAT] } },
  '/api/finance/report/daily': { GET: { kind: 'staff', action: Action.VIEW_FINANCIALS } },
  '/api/finance/report/monthly': { GET: { kind: 'staff', action: Action.VIEW_FINANCIALS } },
  '/api/finance/report/yearly': { GET: { kind: 'staff', action: Action.VIEW_FINANCIALS } },
  '/api/finance': { GET: { kind: 'staff', action: Action.VIEW_FINANCIALS } },
  '/api/finance/verifikasi': { GET: { kind: 'staff', action: Action.VERIFY_PAYMENTS }, POST: { kind: 'staff', action: Action.VERIFY_PAYMENTS } },
  '/api/hotspot/[batchId]': { GET: { kind: 'staff', action: Action.MANAGE_HOTSPOT } },
  '/api/hotspot': { GET: { kind: 'staff', action: Action.MANAGE_HOTSPOT }, POST: { kind: 'staff', action: Action.MANAGE_HOTSPOT } },
  '/api/hr/incentives': { GET: { kind: 'anyStaff' } },
  '/api/hr/payroll-profiles': { GET: { kind: 'staff', action: Action.MANAGE_PAYROLL }, POST: { kind: 'staff', action: Action.MANAGE_PAYROLL } },
  '/api/hr/payrolls/generate': { GET: { kind: 'anyStaff' }, POST: { kind: 'staff', action: Action.MANAGE_PAYROLL }, PUT: { kind: 'staff', action: Action.MANAGE_PAYROLL } },
  '/api/hr/settings': { GET: { kind: 'staff', action: Action.MANAGE_PAYROLL }, PUT: { kind: 'staff', action: Action.MANAGE_PAYROLL } },
  '/api/inventory/consumables/[id]/adjust': { POST: { kind: 'staff', action: Action.MANAGE_INVENTORY } },
  '/api/inventory/consumables': { GET: { kind: 'staff', action: Action.VIEW_INVENTORY }, POST: { kind: 'staff', action: Action.MANAGE_INVENTORY } },
  '/api/inventory/devices/[id]': { PUT: { kind: 'staff', action: Action.MANAGE_INVENTORY }, DELETE: { kind: 'staff', action: Action.MANAGE_INVENTORY } },
  '/api/inventory/devices': { GET: { kind: 'staff', action: Action.VIEW_INVENTORY }, POST: { kind: 'staff', action: Action.MANAGE_INVENTORY } },
  '/api/inventory/logs': { GET: { kind: 'staff', action: Action.VIEW_INVENTORY } },
  '/api/inventory/movement/borrow': { POST: { kind: 'staff', action: Action.MANAGE_INVENTORY } },
  '/api/inventory/movement/handover-confirm': { POST: { kind: 'staff', action: Action.USE_INVENTORY } },
  '/api/inventory/movement/install': { POST: { kind: 'staff', action: Action.USE_INVENTORY } },
  '/api/inventory/movement/return': { POST: { kind: 'staff', action: Action.USE_INVENTORY } },
  '/api/invoices': { GET: { kind: 'staff', action: Action.VIEW_BILLING }, POST: { kind: 'staff', action: Action.MANAGE_BILLING }, PUT: { kind: 'staff', action: Action.MANAGE_BILLING }, DELETE: { kind: 'staff', action: Action.MANAGE_BILLING } },
  '/api/isolir/lookup': { GET: { kind: 'public' } },
  '/api/jobs': { GET: { kind: 'staff', action: Action.VIEW_JOBS }, POST: { kind: 'staff', action: Action.VIEW_JOBS } },
  '/api/logs': { GET: { kind: 'staff', action: Action.VIEW_LOGS } },
  '/api/mitra': { GET: { kind: 'staff', action: Action.MANAGE_MITRA }, POST: { kind: 'staff', action: Action.MANAGE_MITRA } },
  '/api/network/odc': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/network/odp': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/network/topology': { GET: { kind: 'staff', action: Action.VIEW_NETWORK } },
  '/api/olt/[oltId]/discovery': { GET: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]/ont/[ontId]/history': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/olt/[oltId]/ont/[ontId]/reboot': { POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]/ont/[ontId]': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, DELETE: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]/ont': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, PUT: { kind: 'staff', action: Action.MANAGE_NETWORK }, DELETE: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]/test': { POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/[oltId]/ztp': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK }, DELETE: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt/health': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/olt': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/packages': { GET: { kind: 'anyStaff' }, POST: { kind: 'staff', action: Action.MANAGE_BILLING }, PUT: { kind: 'staff', action: Action.MANAGE_BILLING }, DELETE: { kind: 'staff', action: Action.MANAGE_BILLING } },
  '/api/payment/checkout': { POST: { kind: 'staff', action: Action.MANAGE_BILLING } },
  '/api/payment/duitku/webhook': { POST: { kind: 'machine' } },
  '/api/payment/hotspot/checkout': { POST: { kind: 'public' } },
  '/api/payment/hotspot/status': { GET: { kind: 'public' } },
  '/api/payment/simulator/webhook': { POST: { kind: 'machine' } },
  '/api/payment/tripay/webhook': { POST: { kind: 'machine' } },
  '/api/payment/webhook': { POST: { kind: 'machine' } },
  '/api/public/[tenantSlug]/checkout': { POST: { kind: 'public' } },
  '/api/public/[tenantSlug]/invoices': { GET: { kind: 'public' } },
  '/api/public/[tenantSlug]/register': { GET: { kind: 'public' }, POST: { kind: 'public' } },
  '/api/public/check-slug': { GET: { kind: 'public' } },
  '/api/public/invoice/[id]': { GET: { kind: 'public' }, POST: { kind: 'public' } },
  '/api/public/referral/[resellerSlug]': { GET: { kind: 'public' } },
  '/api/radius/acct': { POST: { kind: 'machine' } },
  '/api/radius/auth': { POST: { kind: 'machine' } },
  '/api/radius/sessions': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/reseller/dashboard': { GET: { kind: 'reseller' } },
  '/api/reseller/deposit': { GET: { kind: 'reseller' }, POST: { kind: 'reseller' } },
  '/api/reseller/purchase-voucher': { GET: { kind: 'reseller' }, POST: { kind: 'reseller' } },
  '/api/reseller/referral-link': { GET: { kind: 'reseller' }, POST: { kind: 'reseller' } },
  '/api/reseller/vouchers/[batchId]': { GET: { kind: 'reseller' } },
  '/api/routers/[id]/active': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK }, DELETE: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/routers/[id]/ip-pools': { GET: { kind: 'staff', action: Action.VIEW_NETWORK } },
  '/api/routers/[id]/ping-stats': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/routers/[id]/pppoe-traffic': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/routers/[id]/resource': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/routers/[id]/sync-isolir': { GET: { kind: 'machine' } },
  '/api/routers/[id]/sync/actions': { POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/routers/[id]/sync': { GET: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/routers/[id]/syslog': { GET: { kind: 'staff', action: Action.VIEW_LOGS } },
  '/api/routers/[id]/top-consumers': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/routers/[id]/traffic': { GET: { kind: 'staff', action: Action.MONITOR_NETWORK } },
  '/api/routers/[id]/webhook/session': { POST: { kind: 'machine' } },
  '/api/routers': { GET: { kind: 'staff', action: Action.VIEW_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK }, PUT: { kind: 'staff', action: Action.MANAGE_NETWORK }, DELETE: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/routers/test': { GET: { kind: 'staff', action: Action.MANAGE_NETWORK }, POST: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/settings/setup-guide/[routerId]': { GET: { kind: 'staff', action: Action.MANAGE_NETWORK } },
  '/api/staff': { GET: { kind: 'staff', action: Action.VIEW_STAFF }, POST: { kind: 'staff', action: Action.MANAGE_STAFF } },
  '/api/telegram/webhook/[tenantId]': { POST: { kind: 'machine' } },
  '/api/templates': { GET: { kind: 'staff', action: Action.SEND_MESSAGES }, POST: { kind: 'staff', action: Action.MANAGE_MESSAGING }, PUT: { kind: 'staff', action: Action.MANAGE_MESSAGING }, DELETE: { kind: 'staff', action: Action.MANAGE_MESSAGING } },
  '/api/tenant': { GET: { kind: 'staff', action: Action.MANAGE_SETTINGS }, PUT: { kind: 'staff', action: Action.MANAGE_SETTINGS } },
  '/api/tenant/subscription': { GET: { kind: 'anyStaff' } },
  '/api/tickets/[id]/action': { POST: { kind: 'staff', action: Action.MANAGE_TICKETS } },
  '/api/tickets/[id]/messages': { POST: { kind: 'staff', action: Action.MANAGE_TICKETS } },
  '/api/tickets': { GET: { kind: 'staff', action: Action.VIEW_TICKETS }, POST: { kind: 'staff', action: Action.MANAGE_TICKETS } },
  '/api/whatsapp': { GET: { kind: 'staff', action: Action.SEND_MESSAGES }, POST: { kind: 'staff', action: Action.SEND_MESSAGES } },
};
