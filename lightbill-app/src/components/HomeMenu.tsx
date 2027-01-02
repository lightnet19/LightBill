'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { getUser } from '@/lib/api';
import { visibleNav } from '@/lib/nav-items';

const never = () => () => {};

/** Every page this person can open, as large buttons. Shown on phones only. */
export default function HomeMenu() {
  const { t } = useLanguage();
  const role = useSyncExternalStore(never, () => getUser()?.role ?? '', () => '');
  if (!role) return null;

  return (
    <nav className="home-menu" aria-label={t('Semua menu')}>
      {visibleNav(role).map((group) => (
        <section key={group.section}>
          <h3>{t(group.section)}</h3>
          <div className="home-menu-grid">
            {group.items.filter((item) => item.href !== '/dashboard').map((item) => (
              <Link key={item.href} href={item.href} className="home-menu-item">
                <span aria-hidden="true">{item.icon}</span>
                {t(item.label)}
              </Link>
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}
