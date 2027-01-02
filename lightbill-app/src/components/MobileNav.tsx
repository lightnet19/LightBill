'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/components/LanguageProvider';
import { Action, can } from '@/lib/permissions';

/** The bar under a phone screen for whoever takes payments: the counter is one tap away. */
export default function MobileNav({ role, onMenu }: { role: string; onMenu: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useLanguage();
  // A chat fills the screen down to its input box.
  if (!can(role, Action.VERIFY_PAYMENTS) || pathname.startsWith('/dashboard/livechat')) return null;

  const item = (href: string, icon: string, label: string, main = false) => (
    <button
      className={`mobile-nav-item ${main ? 'mobile-nav-main' : ''} ${pathname === href ? 'active' : ''}`}
      aria-current={pathname === href ? 'page' : undefined}
      onClick={() => router.push(href)}
    >
      <span className="mobile-nav-icon" aria-hidden="true">{icon}</span>
      <span>{t(label)}</span>
    </button>
  );

  return (
    <nav className="mobile-nav no-print" aria-label={t('Menu cepat')}>
      {item('/dashboard', '🏠', 'Beranda')}
      {item('/dashboard/pelanggan', '👥', 'Pelanggan')}
      {item('/dashboard/loket', '💰', 'Bayar', true)}
      {item('/dashboard/billing', '🧾', 'Tagihan')}
      <button className="mobile-nav-item" onClick={onMenu}>
        <span className="mobile-nav-icon" aria-hidden="true">☰</span>
        <span>{t('Menu')}</span>
      </button>
    </nav>
  );
}
