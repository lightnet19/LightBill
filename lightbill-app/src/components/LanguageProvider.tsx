'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  DEFAULT_LANGUAGE, ISP_LANGUAGE_COOKIE, LANGUAGE_COOKIE, formatPeriod, intlLocale, isLanguage, isTranslatedPage, translate,
  type Language, type Vars,
} from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { ispCurrency, setIspLocale, type IspLocale } from '@/lib/isp-money';
import { zoned } from '@/lib/isp-zone';

interface LanguageState {
  /** What the visitor chose; null follows the ISP. */
  chosen: Language | null;
  isp: Language;
  choose: (lang: Language) => void;
  learn: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageState>({ chosen: null, isp: DEFAULT_LANGUAGE, choose: () => {}, learn: () => {} });

const remember = (name: string, lang: Language) => { document.cookie = `${name}=${lang}; path=/; max-age=31536000; samesite=lax`; };

export default function LanguageProvider({ chosen: initial, isp: initialIsp, children }: { chosen: Language | null; isp: Language; children: ReactNode }) {
  const [chosen, setChosen] = useState(initial);
  const [isp, setIsp] = useState(initialIsp);
  const pathname = usePathname();
  const lang = isTranslatedPage(pathname) ? chosen ?? isp : DEFAULT_LANGUAGE;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const choose = useCallback((to: Language) => { remember(LANGUAGE_COOKIE, to); setChosen(to); }, []);
  const learn = useCallback((to: Language) => { remember(ISP_LANGUAGE_COOKIE, to); setIsp(to); }, []);
  const value = useMemo(() => ({ chosen, isp, choose, learn }), [chosen, isp, choose, learn]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** Texts, amounts and dates in the language of the page. */
export function useLanguage() {
  const { chosen, isp, choose, learn } = useContext(LanguageContext);
  const lang = isTranslatedPage(usePathname()) ? chosen ?? isp : DEFAULT_LANGUAGE;
  return useMemo(() => {
    const locale = intlLocale(lang);
    return {
      lang,
      /** For what is sent to a customer rather than read by whoever is looking. */
      ispLanguage: isp,
      choose,
      t: (text: string, vars?: Vars) => translate(text, lang, vars),
      money: (amount: number) => formatMoney(amount, ispCurrency(), lang),
      number: (n: number) => n.toLocaleString(locale),
      period: (p: string) => formatPeriod(p, lang),
      date: (d: string | Date, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
        new Date(d).toLocaleDateString(locale, zoned(options)),
      time: (d: string | Date) => new Date(d).toLocaleTimeString(locale, zoned({ hour: '2-digit', minute: '2-digit' })),
      /** Call before showing anything of an ISP: its currency, timezone and language. */
      setIsp: (tenant: IspLocale | null | undefined) => {
        setIspLocale(tenant);
        if (isLanguage(tenant?.language)) learn(tenant.language);
      },
    };
  }, [lang, isp, choose, learn]);
}
