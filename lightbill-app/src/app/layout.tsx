import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import "./tw.css";
import { ThemeProvider } from "./theme-provider";
import { verifyToken } from '@/lib/jwt';
import { STAFF_COOKIE } from '@/lib/staff-session';
import { tenantLocale, type TenantLocale } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import LanguageProvider from '@/components/LanguageProvider';
import { ISP_LANGUAGE_COOKIE, LANGUAGE_COOKIE, isLanguage } from '@/lib/i18n';

export const metadata: Metadata = {
  title: "Light.Bill — ISP Billing Management System",
  description: "Sistem billing & manajemen ISP modern dengan integrasi MikroTik RouterOS API. Kelola pelanggan PPPoE, DHCP, Hotspot, tagihan, dan notifikasi WhatsApp dalam satu platform.",
  icons: {
    icon: "/Logo Light.Net.png",
    shortcut: "/Logo Light.Net.png",
    apple: "/Logo Light.Net.png",
  },
};

/**
 * Locale of the signed-in staff member's ISP. Without one: of the server's only
 * ISP, else the defaults until the page's data names the ISP.
 */
async function pageLocale(): Promise<TenantLocale & { known: boolean }> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  const session = token ? await verifyToken(token) : null;
  if (session?.type === 'staff' && typeof session.tenantId === 'string') return { ...await tenantLocale(session.tenantId), known: true };
  const tenants = await prisma.tenant.findMany({ take: 2, select: { id: true } }).catch(() => []);
  const only = tenants.length === 1;
  return { ...await tenantLocale(only ? tenants[0].id : ''), known: only };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers renders every page per request, which the CSP
  // nonce (set in src/proxy.ts) requires. The theme script needs it too.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const isp = await pageLocale();
  const jar = await cookies();
  const chosen = jar.get(LANGUAGE_COOKIE)?.value;
  const visited = jar.get(ISP_LANGUAGE_COOKIE)?.value;
  const ispLanguage = !isp.known && isLanguage(visited) ? visited : isp.language;
  return (
    <html lang={isLanguage(chosen) ? chosen : ispLanguage} data-tz={isp.timezone} data-country={isp.country} data-currency={isp.currency} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem nonce={nonce}>
          <LanguageProvider chosen={isLanguage(chosen) ? chosen : null} isp={ispLanguage}>{children}</LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
