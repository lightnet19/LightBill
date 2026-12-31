import { formatPeriod, say, type Language } from '@/lib/i18n';

/** What the payment gateway's page calls the bill, in the ISP's language. */
export function gatewayItemName(tenant: { language: string }, period: string): string {
  const lang: Language = tenant.language === 'en' ? 'en' : 'id';
  const month = formatPeriod(period, lang);
  return say(lang, `Tagihan Internet Periode ${month}`, `Internet bill for ${month}`);
}
