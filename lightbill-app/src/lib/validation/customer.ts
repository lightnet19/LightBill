import { isIPv4 } from 'net';
import { parseDay } from '@/lib/time';
import { callingCode, normalizePhone } from '@/lib/phone-format';

/**
 * Validation for customer data entered by staff, the public registration
 * form and field technicians. Names and addresses later appear in router
 * scripts, OLT commands and notifications, so control characters are never
 * accepted.
 */

const CONTROL = /[\x00-\x1F\x7F]/;

export type FieldErrors = Record<string, string>;

export interface CustomerInputRules {
  /** Where the ISP is: decides what a phone or identity number looks like. */
  country: string;
  /** Fields that must be present. */
  required?: string[];
}

const FIELD_RULES: Record<string, (v: unknown, country: string) => string | null> = {
  name: (v) => text(v, 2, 80),
  nameKtp: (v) => text(v, 2, 80),
  nickname: (v) => text(v, 2, 40),
  address: (v) => text(v, 3, 255),
  notes: (v) => text(v, 0, 1000),
  phone: (v, country) => {
    if (normalizePhone(String(v), country)) return null;
    const example = country === 'ID' ? '08xx / 62xx' : `nomor lokal, atau dengan kode negara seperti +${callingCode(country)}`;
    return `Nomor HP tidak valid (gunakan format ${example}).`;
  },
  idNumber: (v, country) => {
    if (country === 'ID') return /^\d{16}$/.test(String(v).replace(/\s/g, '')) ? null : 'NIK harus 16 digit angka.';
    return text(v, 3, 40);
  },
  ipAddress: (v) => (isIPv4(String(v)) ? null : 'Alamat IP tidak valid.'),
  macAddress: (v) => (/^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/.test(String(v)) ? null : 'MAC address tidak valid.'),
  pppoeUser: (v) => (/^[A-Za-z0-9._@-]{1,64}$/.test(String(v)) ? null : 'Username PPPoE hanya boleh huruf, angka, ".", "_", "@", "-".'),
  pppoePass: (v) => (/^[\x21-\x7E]{1,64}$/.test(String(v)) ? null : 'Password PPPoE tidak boleh berisi spasi atau karakter khusus tak terlihat.'),
  // 29-31 still work: billing uses the last day of shorter months.
  billingDayFixed: (v) => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31 ? null : 'Tanggal tagih harus 1–31.'),
  status: (v) => oneOf(v, ['active', 'isolir', 'nonaktif']),
  billingMode: (v) => oneOf(v, ['FIXED_DATE', 'CYCLE']),
  paymentType: (v) => oneOf(v, ['pascabayar', 'prabayar']),
  installDate: date,
  activatedAt: date,
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v)) ? null : 'Format email tidak valid.'),
};

function text(v: unknown, min: number, max: number): string | null {
  if (typeof v !== 'string') return 'Harus berupa teks.';
  if (CONTROL.test(v.replace(/\r?\n/g, ' ').trim()) ) return 'Tidak boleh berisi karakter kontrol.';
  const len = v.trim().length;
  if (len < min || len > max) return `Panjang harus ${min}–${max} karakter.`;
  return null;
}

function oneOf(v: unknown, allowed: string[]): string | null {
  return allowed.includes(String(v)) ? null : `Pilihan tidak dikenal (${allowed.join(', ')}).`;
}

function date(v: unknown): string | null {
  return !parseDay(v, 'UTC') ? 'Tanggal tidak valid.' : null;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';

/**
 * Validate the known customer fields present in `body`. Empty optional
 * fields are allowed; unknown fields are ignored.
 */
export function validateCustomerInput(body: Record<string, unknown>, rules: CustomerInputRules): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of rules.required ?? []) {
    if (isEmpty(body[field])) errors[field] = 'Wajib diisi.';
  }
  for (const [field, rule] of Object.entries(FIELD_RULES)) {
    if (errors[field] || isEmpty(body[field])) continue;
    const message = rule(body[field], rules.country);
    if (message) errors[field] = message;
  }
  // Names must be single-line (they end up in RouterOS comments and SSIDs).
  for (const field of ['name', 'nameKtp', 'nickname']) {
    if (!errors[field] && typeof body[field] === 'string' && /[\r\n]/.test(body[field] as string)) {
      errors[field] = 'Tidak boleh berisi baris baru.';
    }
  }
  return errors;
}

/** 400 response listing invalid fields, or null when valid. */
export function customerInputError(errors: FieldErrors): Response | null {
  if (Object.keys(errors).length === 0) return null;
  const LABELS: Record<string, string> = {
    name: 'Nama', nameKtp: 'Nama KTP', nickname: 'Nama panggilan', address: 'Alamat', notes: 'Catatan',
    phone: 'No. HP', idNumber: 'NIK', ipAddress: 'IP', macAddress: 'MAC', pppoeUser: 'Username PPPoE',
    pppoePass: 'Password PPPoE', email: 'Email', billingDayFixed: 'Tanggal tagih', status: 'Status',
    billingMode: 'Mode tagihan', paymentType: 'Tipe pembayaran', installDate: 'Tanggal pasang', activatedAt: 'Tanggal aktivasi',
  };
  // One field a line: the page translates them one by one (lib/i18n.ts).
  const summary = Object.entries(errors).map(([f, m]) => `${LABELS[f] ?? f}: ${m}`).join('\n');
  return Response.json({ error: `Data tidak valid. ${summary}`, fields: errors }, { status: 400 });
}
