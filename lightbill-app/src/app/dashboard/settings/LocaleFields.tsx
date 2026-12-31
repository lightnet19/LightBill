'use client';
import { useMemo } from 'react';
import { Coins, Globe, Languages } from 'lucide-react';
import TimezoneField from './TimezoneField';
import { COUNTRIES } from '@/lib/countries';
import { currencySymbol, formatMoney, fromUnits } from '@/lib/money';
import { callingCode } from '@/lib/phone-format';
import { LANGUAGES, type Language } from '@/lib/i18n';

export interface LocaleSettings { country: string; currency: string; timezone: string; language: Language }

/** [code, name] sorted by name, in Indonesian. */
function named(type: 'region' | 'currency', codes: Iterable<string>): [string, string][] {
  const names = new Intl.DisplayNames('id', { type });
  return [...codes].map((c): [string, string] => [c, names.of(c) ?? c]).sort((a, b) => a[1].localeCompare(b[1], 'id'));
}

/** Where the ISP is. Picking a country fills in its currency, timezone and language. */
export default function LocaleFields({ value, currencyLocked, onChange }: {
  value: LocaleSettings;
  /** Amounts exist in the current currency. */
  currencyLocked: boolean;
  onChange: (change: Partial<LocaleSettings>) => void;
}) {
  const countries = useMemo(() => named('region', COUNTRIES.keys()), []);
  const currencies = useMemo(() => named('currency', Intl.supportedValuesOf('currency')), []);
  const pick = (country: string) => {
    const suggested = COUNTRIES.get(country)!;
    onChange({ country, timezone: suggested.timezone, language: country === 'ID' ? 'id' : 'en', ...(currencyLocked ? {} : { currency: suggested.currency }) });
  };
  return (
    <>
      <div className="grid-cols-2 grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="form-group mb-0">
          <label className="form-label flex items-center gap-1" htmlFor="country">
            <Globe size={12} style={{ color: 'var(--primary)' }} /> Negara
          </label>
          <select id="country" className="form-control" value={value.country} onChange={(e) => pick(e.target.value)}>
            {countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          {value.country && (
            <span className="text-xs text-muted" style={{ display: 'block', marginTop: 4 }}>
              Nomor telepon tanpa kode negara dianggap nomor +{callingCode(value.country)}. Nomor negara lain ditulis dengan tanda +.
            </span>
          )}
        </div>
        <div className="form-group mb-0">
          <label className="form-label flex items-center gap-1" htmlFor="currency">
            <Coins size={12} style={{ color: 'var(--primary)' }} /> Mata Uang
          </label>
          <select id="currency" className="form-control" value={value.currency} disabled={currencyLocked} onChange={(e) => onChange({ currency: e.target.value })}>
            {currencies.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
          </select>
          {value.currency && (
            <span className="text-xs text-muted" style={{ display: 'block', marginTop: 4 }}>
              {currencyLocked
                ? 'Tidak bisa diganti karena sudah ada paket atau transaksi dalam mata uang ini.'
                : <>Contoh: <strong>{formatMoney(fromUnits(1234.5, value.currency), value.currency)}</strong>. Pilih sebelum membuat paket; sesudah itu tidak bisa diganti.</>}
              {value.currency !== 'IDR' && ` Payment gateway online hanya menerima Rupiah, jadi pembayaran dalam ${currencySymbol(value.currency)} dicatat manual.`}
            </span>
          )}
        </div>
      </div>
      <TimezoneField value={value.timezone} onChange={(timezone) => onChange({ timezone })} />
      <div className="form-group mb-0">
        <label className="form-label flex items-center gap-1" htmlFor="language">
          <Languages size={12} style={{ color: 'var(--primary)' }} /> Bahasa
        </label>
        <select id="language" className="form-control" value={value.language} onChange={(e) => onChange({ language: e.target.value as Language })}>
          {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        <span className="text-xs text-muted" style={{ display: 'block', marginTop: 4 }}>
          Untuk halaman pelanggan, portal mitra, login, menu, dan beranda dashboard, serta pesan WhatsApp, email, Telegram, dan bot. Di halaman, tiap orang bisa menggantinya sendiri. Halaman dashboard lainnya masih berbahasa Indonesia.
        </span>
      </div>
    </>
  );
}
