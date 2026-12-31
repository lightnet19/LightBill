/**
 * Languages of the customer pages. The Indonesian text in the code is the key:
 * t('Bayar Sekarang') shows that text, or its entry in src/lib/en.ts. A text
 * without an entry stays Indonesian (test/i18n.test.ts finds those).
 */
import { EN, EN_PATTERNS } from '@/lib/en';

export type Language = 'id' | 'en';
export const DEFAULT_LANGUAGE: Language = 'id';
export const LANGUAGES: Record<Language, string> = { id: 'Bahasa Indonesia', en: 'English' };
export const isLanguage = (v: unknown): v is Language => v === 'id' || v === 'en';

/** The visitor's own choice, and the language of the ISP last visited. */
export const LANGUAGE_COOKIE = 'lb_lang';
export const ISP_LANGUAGE_COOKIE = 'lb_isp_lang';

/** Pages for customers. */
export const isCustomerPage = (path: string): boolean => /^\/(client|invoice|isolir|bayar|daftar|hotspot|ref)(\/|$)/.test(path);

/**
 * Where texts follow the reader's language. In the dashboard the menu and the
 * home page do; its other pages have no English yet and stay Indonesian.
 */
export const isTranslatedPage = (path: string): boolean => isCustomerPage(path) || /^\/(reseller|dashboard|login)(\/|$)/.test(path);

/**
 * A message the server sends (WhatsApp, email, Telegram, bot), written in both
 * languages side by side: the ISP's language picks one.
 */
export const say = (lang: Language, id: string, en: string): string => (lang === 'en' ? en : id);

/** For Intl: day before month in both, so 05/06 means the same everywhere. */
export const intlLocale = (lang: Language): string => (lang === 'en' ? 'en-GB' : 'id-ID');

export type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : text);

/** Texts composed by the server, such as "Buka aplikasi {app}.", recognised by their fixed parts. */
const patterns = Object.entries(EN_PATTERNS).map(([id, en]) => {
  const names: string[] = [];
  const source = id.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, name) => { names.push(name); return '(.+?)'; });
  return { re: new RegExp(`^${source}$`, 's'), names, en };
});

const INVALID_DATA = 'Data tidak valid. ';

export function translate(text: string, lang: Language, vars?: Vars): string {
  if (lang === DEFAULT_LANGUAGE) return fill(text, vars);
  const known = EN[text];
  if (known !== undefined) return fill(known, vars);
  // Invalid customer data: a heading, then "Field: what is wrong" a line each.
  if (text.startsWith(INVALID_DATA)) {
    const lines = text.slice(INVALID_DATA.length).split('\n').map((line) => {
      const [field, ...rest] = line.split(': ');
      return `${translate(field, lang)}: ${translate(rest.join(': '), lang)}`;
    });
    return `${translate(INVALID_DATA.trim(), lang)} ${lines.join('\n')}`;
  }
  for (const { re, names, en } of patterns) {
    const m = re.exec(text);
    if (m) return fill(en, Object.fromEntries(names.map((name, i) => [name, translate(m[i + 1], lang)])));
  }
  return fill(text, vars);
}

/** "2026-05" -> "Mei 2026" or "May 2026". */
export function formatPeriod(period: string, lang: Language = DEFAULT_LANGUAGE): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m || +m[2] < 1 || +m[2] > 12) return period;
  return new Intl.DateTimeFormat(intlLocale(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(+m[1], +m[2] - 1));
}
