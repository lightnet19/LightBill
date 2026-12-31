import prisma from '@/lib/prisma';
import { DEFAULT_COUNTRY, DEFAULT_CURRENCY } from '@/lib/countries';
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '@/lib/i18n';
import { appTimezone } from '@/lib/time';

/** What an ISP's dates, phone numbers and amounts are read and written with. */
export interface TenantLocale { timezone: string; country: string; currency: string; /** Of the pages for its customers. */ language: Language }

/** The timezone of an ISP from its record. */
export const zoneOf = (tenant: { timezone: string | null }): string => tenant.timezone || appTimezone();

export const localeOf = (tenant: { timezone: string | null; country: string; currency: string; language: string }): TenantLocale =>
  ({ timezone: zoneOf(tenant), country: tenant.country, currency: tenant.currency, language: isLanguage(tenant.language) ? tenant.language : DEFAULT_LANGUAGE });

/** The same for an ISP whose record is not at hand. */
export async function tenantLocale(tenantId: string): Promise<TenantLocale> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true, country: true, currency: true, language: true } });
  return localeOf(tenant ?? { timezone: null, country: DEFAULT_COUNTRY, currency: DEFAULT_CURRENCY, language: DEFAULT_LANGUAGE });
}

export const tenantZone = async (tenantId: string): Promise<string> => (await tenantLocale(tenantId)).timezone;
