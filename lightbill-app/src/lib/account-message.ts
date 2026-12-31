import { formatMoney } from '@/lib/money';
import { say } from '@/lib/i18n';
import type { TenantLocale } from '@/lib/tenant-zone';

/** A customer's PPPoE account, sent when it is created and again on request. */
export function accountDetailsMessage(
  customer: { name: string; pppoeUser: string | null; pppoePass: string | null; package: { name: string; price: number } | null; router: { name: string } | null },
  isp: string,
  { currency, language }: Pick<TenantLocale, 'currency' | 'language'>,
): string {
  const user = customer.pppoeUser || '-';
  const pass = customer.pppoePass || '-';
  const pkg = customer.package?.name ?? '-';
  const price = formatMoney(customer.package?.price || 0, currency, language);
  const router = customer.router?.name ?? '-';
  return say(language,
    `📢 *DETAIL KONEKSI ${isp.toUpperCase()}*\n\nHalo Kak *${customer.name}*,\n\nBerikut rincian akun internet PPPoE Anda:\n\n• *Username:* \`${user}\`\n• *Password:* \`${pass}\`\n• *Paket:* ${pkg}\n• *Harga:* ${price}/bln\n• *Router:* ${router}\n\n_Harap simpan detail akun ini dengan baik untuk konfigurasi router/ONT Anda._\n\nTerima kasih,\n*${isp}*`,
    `📢 *${isp.toUpperCase()} CONNECTION DETAILS*\n\nHello *${customer.name}*,\n\nHere is your PPPoE internet account:\n\n• *Username:* \`${user}\`\n• *Password:* \`${pass}\`\n• *Package:* ${pkg}\n• *Price:* ${price}/month\n• *Router:* ${router}\n\n_Keep these details for setting up your router or modem._\n\nThank you,\n*${isp}*`);
}
