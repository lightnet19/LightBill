'use client';

import { useTheme } from 'next-themes';
import { useState } from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { useIsClient } from '@/lib/use-is-client';

export default function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  // Avoid hydration mismatch: the theme is only known in the browser
  const mounted = useIsClient();

  if (!mounted) {
    return (
      <div className="theme-switcher-placeholder" aria-hidden="true">
        <span className="theme-icon">🌙</span>
      </div>
    );
  }

  const currentThemeIcon = () => {
    switch (theme) {
      case 'light':
        return '☀️';
      case 'dark':
        return '🌙';
      default:
        return '💻';
    }
  };

  const getThemeLabel = (name: string) => {
    switch (name) {
      case 'light':
        return 'Terang';
      case 'dark':
        return 'Gelap';
      default:
        return 'Otomatis';
    }
  };

  return (
    <div className="theme-switcher-container">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="theme-switcher-toggle"
        title={t('Ubah Tema')}
        aria-expanded={isOpen}
      >
        <span className="theme-icon">{currentThemeIcon()}</span>
        <span className="theme-label-active">{t(getThemeLabel(theme || 'system'))}</span>
        <span className="theme-chevron">{isOpen ? '▲' : '▼'}</span>
      </button>

      {isOpen && (
        <>
          <div className="theme-dropdown-overlay" onClick={() => setIsOpen(false)} />
          <div className="theme-dropdown-menu">
            <button
              onClick={() => {
                setTheme('light');
                setIsOpen(false);
              }}
              className={`theme-dropdown-item ${theme === 'light' ? 'active' : ''}`}
            >
              <span className="theme-icon">☀️</span>
              <span className="theme-label">{t('Terang')}</span>
            </button>
            <button
              onClick={() => {
                setTheme('dark');
                setIsOpen(false);
              }}
              className={`theme-dropdown-item ${theme === 'dark' ? 'active' : ''}`}
            >
              <span className="theme-icon">🌙</span>
              <span className="theme-label">{t('Gelap')}</span>
            </button>
            <button
              onClick={() => {
                setTheme('system');
                setIsOpen(false);
              }}
              className={`theme-dropdown-item ${theme === 'system' ? 'active' : ''}`}
            >
              <span className="theme-icon">💻</span>
              <span className="theme-label">{t('Otomatis')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
