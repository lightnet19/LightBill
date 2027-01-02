'use client';
import { useLanguage } from '@/components/LanguageProvider';

export interface BottomBarItem { label: string; icon: string; onClick: () => void; active?: boolean; main?: boolean; count?: number }

/** The bar under a phone screen (hidden on a computer by .mobile-nav). */
export default function BottomBar({ items }: { items: BottomBarItem[] }) {
  const { t } = useLanguage();
  return (
    <nav className="mobile-nav no-print" aria-label={t('Menu cepat')}>
      {items.map(({ label, icon, onClick, active, main, count }) => (
        <button
          key={label}
          type="button"
          className={`mobile-nav-item ${main ? 'mobile-nav-main' : ''} ${active ? 'active' : ''}`}
          aria-current={active ? 'page' : undefined}
          onClick={onClick}
        >
          <span className="mobile-nav-icon" aria-hidden="true">{icon}</span>
          <span>{t(label)}{count ? ` (${count})` : ''}</span>
        </button>
      ))}
    </nav>
  );
}
