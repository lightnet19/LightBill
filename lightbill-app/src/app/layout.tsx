import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./tw.css";
import { ThemeProvider } from "./theme-provider";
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

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers renders every page per request, which the CSP
  // nonce (set in src/proxy.ts) requires. The theme script needs it too.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="id" data-tz={appTimezone()} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem nonce={nonce}>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
