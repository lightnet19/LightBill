import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "./theme-provider";

export const metadata: Metadata = {
  title: "Light.Bill — ISP Billing Management System",
  description: "Sistem billing & manajemen ISP modern dengan integrasi MikroTik RouterOS API. Kelola pelanggan PPPoE, DHCP, Hotspot, tagihan, dan notifikasi WhatsApp dalam satu platform.",
  icons: {
    icon: "/Logo Light.Net.png",
    shortcut: "/Logo Light.Net.png",
    apple: "/Logo Light.Net.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

