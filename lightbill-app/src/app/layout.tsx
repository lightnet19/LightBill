import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import "./tw.css";
import { ThemeProvider } from "./theme-provider";
import { verifyToken } from '@/lib/jwt';
import { STAFF_COOKIE } from '@/lib/staff-session';
import { tenantLocale, type TenantLocale } from '@/lib/tenant-zone';
import { DEFAULT_COUNTRY, DEFAULT_CURRENCY } from '@/lib/countries';
import { appTimezone } from '@/lib/time';

export const metadata: Metadata = {
  title: "Light.Bill — ISP Billing Management System",
  description: "Sistem billing & manajemen ISP modern dengan integrasi MikroTik RouterOS API. Kelola pelanggan PPPoE, DHCP, Hotspot, tagihan, dan notifikasi WhatsApp dalam satu platform.",
  icons: {
    icon: "/Logo Light.Net.png",
    shortcut: "/Logo Light.Net.png",
    apple: "/Logo Light.Net.png",
  },
};

/** Timezone, country and currency of the signed-in staff member's ISP, else the defaults. */
async function staffLocale(): Promise<TenantLocale> {
  const fallback = { timezone: appTimezone(), country: DEFAULT_COUNTRY, currency: DEFAULT_CURRENCY };
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  const session = token ? await verifyToken(token) : null;
  if (session?.type !== 'staff' || typeof session.tenantId !== 'string') return fallback;
  return tenantLocale(session.tenantId).catch(() => fallback);
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers renders every page per request, which the CSP
  // nonce (set in src/proxy.ts) requires. The theme script needs it too.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const isp = await staffLocale();
  return (
    <html lang="id" data-tz={isp.timezone} data-country={isp.country} data-currency={isp.currency} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem nonce={nonce}>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
