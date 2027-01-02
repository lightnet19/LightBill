import { Action, can } from '@/lib/permissions';

interface NavItem { href: string; label: string; icon: string; actions?: Action[] }

/** The dashboard's menu: the sidebar, and the grid on a phone's home screen. */
export const NAV_ITEMS: { section: string; items: NavItem[] }[] = [
  { section: 'Menu Utama', items: [
    { href: '/dashboard', label: 'Dashboard', icon: '📊' },
    { href: '/dashboard/loket', label: 'Loket Kasir', icon: '💰', actions: [Action.COLLECT_PAYMENTS] },
    { href: '/dashboard/setoran', label: 'Setoran & Komisi', icon: '🤝', actions: [Action.COLLECT_PAYMENTS] },
    { href: '/dashboard/pelanggan', label: 'Pelanggan', icon: '👥', actions: [Action.VIEW_CUSTOMERS] },
    { href: '/dashboard/billing', label: 'Billing & Tagihan', icon: '💳', actions: [Action.VIEW_BILLING] },
    { href: '/dashboard/registrasi', label: 'Registrasi Lapangan', icon: '📝', actions: [Action.SUBMIT_REGISTRATION, Action.APPROVE_REGISTRATION] },
    { href: '/dashboard/monitor', label: 'Monitor Koneksi', icon: '📡', actions: [Action.MONITOR_NETWORK] },
  ]},
  { section: 'Jaringan', items: [
    { href: '/dashboard/routers', label: 'Router Manager', icon: '🔧', actions: [Action.VIEW_NETWORK] },
    { href: '/dashboard/olt', label: 'OLT Manager', icon: '⚡', actions: [Action.MANAGE_NETWORK] },
    { href: '/dashboard/paket', label: 'Paket Layanan', icon: '📦', actions: [Action.MANAGE_BILLING] },
    { href: '/dashboard/hotspot', label: 'Hotspot & Voucher', icon: '📶', actions: [Action.MANAGE_HOTSPOT] },
    { href: '/dashboard/network', label: 'Network & ODP', icon: '🕸️', actions: [Action.VIEW_NETWORK] },
    { href: '/dashboard/gangguan', label: 'Gangguan Jaringan', icon: '🚧', actions: [Action.VIEW_NETWORK] },
  ]},
  { section: 'Komunikasi', items: [
    { href: '/dashboard/livechat', label: 'Live Chat', icon: '💬', actions: [Action.USE_LIVECHAT] },
    { href: '/dashboard/tickets', label: 'Helpdesk Tickets', icon: '🎫', actions: [Action.VIEW_TICKETS] },
    { href: '/dashboard/whatsapp', label: 'WhatsApp Blast', icon: '🚀', actions: [Action.MANAGE_MESSAGING] },
    { href: '/dashboard/templates', label: 'Template Pesan', icon: '📝', actions: [Action.MANAGE_MESSAGING] },
  ]},
  { section: 'Laporan & Staf', items: [
    { href: '/dashboard/finance', label: 'Pembukuan Kas', icon: '💵', actions: [Action.VIEW_FINANCIALS] },
    { href: '/dashboard/finance/verifikasi', label: 'Verifikasi Bukti Bayar', icon: '📑', actions: [Action.VERIFY_PAYMENTS] },
    { href: '/dashboard/analytics', label: 'Analitik & Prediksi Churn', icon: '📈', actions: [Action.VIEW_ANALYTICS] },
    { href: '/dashboard/inventory', label: 'Stok & Inventaris', icon: '🗃️', actions: [Action.VIEW_INVENTORY] },
    { href: '/dashboard/staff', label: 'Karyawan & Absensi', icon: '👷', actions: [Action.VIEW_STAFF, Action.RECORD_ATTENDANCE] },
    { href: '/dashboard/payroll', label: 'Penggajian & Insentif', icon: '💸', actions: [Action.MANAGE_PAYROLL] },
    { href: '/dashboard/logs', label: 'Log Aktivitas', icon: '📜', actions: [Action.VIEW_LOGS] },
    { href: '/dashboard/settings/setup-guide', label: 'Setup Guide & Isolir', icon: '🛠️', actions: [Action.MANAGE_NETWORK] },
    { href: '/dashboard/settings/changelog', label: 'Changelog Sistem', icon: '📜', actions: [Action.MANAGE_SETTINGS] },
    { href: '/dashboard/settings', label: 'Pengaturan ISP', icon: '⚙️', actions: [Action.MANAGE_SETTINGS] },
    { href: '/dashboard/security', label: 'Keamanan Akun', icon: '🔐' },
  ]},
];

/** The menu as this role may use it: items it cannot open are left out. */
export function visibleNav(role: string) {
  return NAV_ITEMS
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.actions || item.actions.some((action) => can(role, action))) }))
    .filter((group) => group.items.length > 0);
}
