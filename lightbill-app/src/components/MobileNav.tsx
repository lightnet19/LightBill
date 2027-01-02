'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/components/LanguageProvider';
import { Action, can } from '@/lib/permissions';

interface Item { href: string; icon: string; label: string; action?: Action }

const HOME: Item = { href: '/dashboard', icon: '🏠', label: 'Beranda' };
const CUSTOMERS: Item = { href: '/dashboard/pelanggan', icon: '👥', label: 'Pelanggan', action: Action.VIEW_CUSTOMERS };
const TICKETS: Item = { href: '/dashboard/tickets', icon: '🎫', label: 'Tiket', action: Action.VIEW_TICKETS };
const BILLS: Item = { href: '/dashboard/billing', icon: '🧾', label: 'Tagihan', action: Action.VIEW_BILLING };
/** The one job each kind of staff does most, as the large button in the middle. */
const MAIN: Item[] = [
  { href: '/dashboard/loket', icon: '💰', label: 'Bayar', action: Action.COLLECT_PAYMENTS },
  { href: '/dashboard/registrasi', icon: '📝', label: 'Registrasi', action: Action.SUBMIT_REGISTRATION },
  { href: '/dashboard/monitor', icon: '📡', label: 'Monitor', action: Action.MONITOR_NETWORK },
];

/** The bar under a phone screen: what this role reaches for is one tap away. */
export default function MobileNav({ role, onMenu }: { role: string; onMenu: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useLanguage();
  // A chat fills the screen down to its input box.
  if (pathname.startsWith('/dashboard/livechat')) return null;

  const allowed = (i: Item) => !i.action || can(role, i.action);
  const main = MAIN.find(allowed);
  const sides = (main?.action === Action.COLLECT_PAYMENTS ? [CUSTOMERS, BILLS] : [TICKETS, CUSTOMERS]).filter(allowed);

  const item = ({ href, icon, label }: Item, large = false) => (
    <button
      key={href}
      className={`mobile-nav-item ${large ? 'mobile-nav-main' : ''} ${pathname === href ? 'active' : ''}`}
      aria-current={pathname === href ? 'page' : undefined}
      onClick={() => router.push(href)}
    >
      <span className="mobile-nav-icon" aria-hidden="true">{icon}</span>
      <span>{t(label)}</span>
    </button>
  );

  return (
    <nav className="mobile-nav no-print" aria-label={t('Menu cepat')}>
      {item(HOME)}
      {sides.slice(0, 1).map((i) => item(i))}
      {main && item(main, true)}
      {sides.slice(1).map((i) => item(i))}
      <button className="mobile-nav-item" onClick={onMenu}>
        <span className="mobile-nav-icon" aria-hidden="true">☰</span>
        <span>{t('Menu')}</span>
      </button>
    </nav>
  );
}
