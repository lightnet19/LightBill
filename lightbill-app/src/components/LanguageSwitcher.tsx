'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { LANGUAGES } from '@/lib/i18n';

/** Shows the other language; customers may prefer it to their ISP's. */
export default function LanguageSwitcher() {
  const { lang, choose } = useLanguage();
  const other = lang === 'id' ? 'en' : 'id';
  return (
    <button type="button" className="theme-switcher-toggle" lang={other} title={LANGUAGES[other]} aria-label={LANGUAGES[other]} onClick={() => choose(other)}>
      {other.toUpperCase()}
    </button>
  );
}
