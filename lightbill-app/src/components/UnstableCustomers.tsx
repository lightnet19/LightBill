'use client';
import { useEffect, useState } from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { apiFetch, formatDate } from '@/lib/api';
import { afterEffect } from '@/lib/after-effect';
import { waNumber } from '@/lib/phone-format';
import { ispCountry } from '@/lib/isp-money';

interface Row { id: string; name: string; pppoeUser: string | null; phone: string | null; address: string | null; drops: number; last: string }

/** Who to visit before they complain. */
export default function UnstableCustomers() {
  const { t, time, lang } = useLanguage();
  const [days, setDays] = useState(7);
  const [min, setMin] = useState(5);
  const [data, setData] = useState<{ reporting: boolean; customers: Row[] } | null>(null);

  useEffect(() => afterEffect(async () => {
    try {
      const res = await apiFetch(`/api/monitor/unstable?days=${days}&min=${min}`);
      if (res.ok) setData(await res.json());
    } catch { /* the dashboard shows that loading failed */ }
  }), [days, min]);

  return (
    <div className="card">
      <h3 className="font-bold mb-2">{t('Sering Putus')}</h3>
      <div className="flex flex-wrap gap-2 mb-3">
        <select className="form-select w-auto" aria-label={t('Rentang waktu')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30].map((n) => <option key={n} value={n}>{t('{n} hari terakhir', { n })}</option>)}
        </select>
        <select className="form-select w-auto" aria-label={t('Paling sedikit putus')} value={min} onChange={(e) => setMin(Number(e.target.value))}>
          {[3, 5, 10, 20].map((n) => <option key={n} value={n}>{t('Putus minimal {n}×', { n })}</option>)}
        </select>
      </div>
      {data && !data.reporting && (
        <div className="text-sm text-muted">{t('Belum ada riwayat sesi. Pasang skrip on-up/on-down dari Setup Guide di router, atau gunakan RADIUS.')}</div>
      )}
      {data?.reporting && data.customers.length === 0 && <div className="text-sm text-muted">{t('Tidak ada pelanggan yang putus sebanyak itu.')}</div>}
      {data?.customers.map((c) => (
        <div key={c.id} className="flex justify-between items-center gap-3 py-2">
          <div className="min-w-0">
            <div className="font-semibold">{c.name}</div>
            <div className="text-xs text-muted truncate">{c.pppoeUser ?? '-'} · {t('Terakhir putus')} {formatDate(c.last, lang)} {time(c.last)}</div>
          </div>
          <div className="flex items-center gap-2">
            <span className="badge badge-isolir">{t('{n}× putus', { n: c.drops })}</span>
            {c.phone && <a className="btn btn-ghost btn-sm" href={`https://wa.me/${waNumber(c.phone, ispCountry())}`} target="_blank" rel="noreferrer">{t('💬 WhatsApp')}</a>}
          </div>
        </div>
      ))}
    </div>
  );
}
