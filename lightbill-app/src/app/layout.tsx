import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import "./tw.css";
import { ThemeProvider } from "./theme-provider";
import { verifyToken } from '@/lib/jwt';
import { STAFF_COOKIE } from '@/lib/staff-session';
import { tenantZone } from '@/lib/tenant-zone';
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

/** The timezone of the signed-in staff member's ISP, else the server's default. */
async function staffZone(): Promise<string> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  const session = token ? await verifyToken(token) : null;
  if (session?.type !== 'staff' || typeof session.tenantId !== 'string') return appTimezone();
  return tenantZone(session.tenantId).catch(() => appTimezone());
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers renders every page per request, which the CSP
  // nonce (set in src/proxy.ts) requires. The theme script needs it too.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="id" data-tz={await staffZone()} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem nonce={nonce}>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
