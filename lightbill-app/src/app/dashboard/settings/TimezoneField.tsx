'use client';
import { intlLocale } from '@/lib/i18n';
import { useLanguage } from '@/components/LanguageProvider';
import { useMemo } from 'react';
import { Clock } from 'lucide-react';

const INDONESIA: [string, string][] = [
  ['Asia/Jakarta', 'WIB (Jakarta)'],
  ['Asia/Makassar', 'WITA (Makassar)'],
  ['Asia/Jayapura', 'WIT (Jayapura)'],
];

/** "UTC+07:00" at this moment (daylight saving time changes it). */
function offsetOf(tz: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? '';
  return name === 'GMT' ? 'UTC+00:00' : name.replace('GMT', 'UTC');
}

/** Every timezone in the world by region, labelled by city so that typing its name finds it. */
function regions(): [string, [string, string][]][] {
  const groups = new Map<string, [string, string][]>([['Indonesia', INDONESIA.map(([tz, label]) => [tz, `${label}, ${offsetOf(tz)}`])]]);
  for (const tz of ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')]) {
    if (INDONESIA.some(([z]) => z === tz)) continue;
    const [region, ...city] = tz.split('/');
    const group = city.length ? region : 'Lainnya';
    const label = `${(city.length ? city.join(', ') : tz).replace(/_/g, ' ')}, ${offsetOf(tz)}`;
    groups.set(group, [...(groups.get(group) ?? []), [tz, label]]);
  }
  return [...groups];
}

export default function TimezoneField({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const { t, lang } = useLanguage();
  const groups = useMemo(() => regions(), []);
  // Browsers may know a zone under an older name than the server does.
  const listed = groups.some(([, zones]) => zones.some(([tz]) => tz === value));
  return (
    <div className="form-group mb-0">
      <label className="form-label flex items-center gap-1" htmlFor="timezone">
        <Clock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Zona Waktu ISP')}
      </label>
      <select id="timezone" className="form-control" value={value} onChange={(e) => onChange(e.target.value)}>
        {!listed && value && <option value={value}>{value}</option>}
        {groups.map(([region, zones]) => (
          <optgroup key={region} label={region}>
            {zones.map(([tz, label]) => <option key={tz} value={tz}>{label}</option>)}
          </optgroup>
        ))}
      </select>
      {value && (
        <span className="text-xs text-muted" style={{ display: 'block', marginTop: 4 }}>
          {t('Sekarang di sana:')}{' '}<strong>{new Intl.DateTimeFormat(intlLocale(lang), { timeZone: value, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date())}</strong>{t('. Dipakai untuk tanggal tagih, jatuh tempo, isolir, laporan, dan absensi. Bila diganti, tanggal jatuh tempo dan tanggal tagih yang sudah ada tetap sama.')}
        </span>
      )}
    </div>
  );
}
