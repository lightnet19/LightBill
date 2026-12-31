// Client-safe: no server imports, so editors can use it too.
/**
 * Variables a WhatsApp blast template may use. One list, so the blast route,
 * the editor chips and the preview cannot drift apart again.
 */
export const TEMPLATE_VARIABLES = [
  { code: '{nama}', desc: 'Nama pelanggan' },
  { code: '{id}', desc: 'ID pelanggan' },
  { code: '{tagihan}', desc: 'Total tagihan (termasuk pajak dan biaya admin)' },
  { code: '{jatuh_tempo}', desc: 'Tanggal jatuh tempo' },
  { code: '{periode}', desc: 'Bulan tagihan, mis. Desember 2026' },
  { code: '{paket}', desc: 'Paket internet' },
  { code: '{speed}', desc: 'Kecepatan paket' },
  { code: '{link_bayar}', desc: 'Halaman bayar tagihan terbaru' },
  { code: '{link_portal}', desc: 'Portal pelanggan' },
  { code: '{isp_name}', desc: 'Nama ISP' },
  { code: '{isp_phone}', desc: 'Nomor kontak ISP' },
  { code: '{admin_phone}', desc: 'Nomor WA admin (sama dengan nomor kontak ISP)' },
] as const;


/** Example values for editor previews. Never sent to a customer. */
export const SAMPLE_VALUES: Record<string, string> = {
  nama: 'Ahmad Fauzi',
  id: 'cm0example',
  tagihan: 'Rp 150.000',
  jatuh_tempo: '5 Januari 2027',
  periode: 'Desember 2026',
  paket: 'LightHome 20 Mbps',
  speed: '20 Mbps',
  link_bayar: 'https://billing.contoh.id/invoice/inv-8820',
  link_portal: 'https://billing.contoh.id/client/login',
  isp_name: 'ISP Anda',
  isp_phone: '081234567890',
  admin_phone: '081234567890',
};

// {nama}, {{nama}}, { Nama } all mean the same variable.
const PLACEHOLDER = /\{\{\s*([A-Za-z_]+)\s*\}\}|\{\s*([A-Za-z_]+)\s*\}/g;

/** Fills {variable} placeholders; an unknown {word} is left as typed. */
export function renderTemplate(text: string, values: Record<string, string>): string {
  return text
    // The amount already carries its currency, so "Rp {tagihan}" must not repeat it.
    .replace(/\bRp\.?[ \t]*(?=\{\{?\s*tagihan\s*\})/gi, '')
    .replace(PLACEHOLDER, (whole, double: string | undefined, single: string | undefined) => {
      const key = (double ?? single)!.toLowerCase();
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : whole;
    });
}
