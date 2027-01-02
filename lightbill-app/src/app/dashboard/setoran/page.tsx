'use client';
import { useCallback, useEffect, useState } from 'react';
import MoneyInput from '@/components/MoneyInput';
import { useLanguage } from '@/components/LanguageProvider';
import { apiFetch, formatDate } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { afterEffect } from '@/lib/after-effect';

interface Row { id: string; name: string; held: number; commission: number; commissionType: 'flat' | 'percentage' | null; commissionValue: number; commissionPayout: 'payroll' | 'potong' }
interface Deposit { id: string; amount: number; note: string | null; createdAt: string; staff: string; receivedBy: string }
interface Data { manage: boolean; methods: string[]; staff: Row[]; deposits: Deposit[] }

function StaffCard({ row, manage, reload }: { row: Row; manage: boolean; reload: () => Promise<void> }) {
  const { t, money } = useLanguage();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [type, setType] = useState(row.commissionType ?? '');
  const [value, setValue] = useState(row.commissionType ? String(row.commissionValue) : '');
  const [payout, setPayout] = useState(row.commissionPayout);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (method: 'POST' | 'PUT', body: object, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/setoran', { method, body: JSON.stringify({ staffId: row.id, ...body }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setAmount('');
      setNote('');
      setMessage({ ok: true, text: done });
      await reload();
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card mb-3">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <div className="font-bold">{row.name}</div>
          <div className="text-xs text-muted">{t('Komisi bulan ini')}: {money(row.commission)}</div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted">{t('Belum disetor')}</div>
          <div className="text-lg font-extrabold">{money(row.held)}</div>
        </div>
      </div>

      {manage && row.held > 0 && (
        <div className="flex flex-col gap-2 mt-3">
          <label className="form-label" htmlFor={`amount-${row.id}`}>{t('Uang diterima dari karyawan ini')}</label>
          <MoneyInput id={`amount-${row.id}`} className="form-input" inputMode="decimal" value={amount} onChange={setAmount} />
          <input className="form-input" aria-label={t('Catatan (opsional)')} placeholder={t('Catatan (opsional)')} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary" disabled={busy} onClick={() => setAmount(String(row.held))}>{t('Semua')}</button>
            <button className="btn btn-primary flex-1" disabled={busy || !(Number(amount) > 0)} onClick={() => send('POST', { amount: Number(amount), note }, t('Setoran dicatat.'))}>{t('Terima Setoran')}</button>
          </div>
        </div>
      )}

      {manage && (
        <details className="mt-3">
          <summary className="text-sm cursor-pointer">{t('Atur komisi per tagihan yang ditagih')}</summary>
          <div className="flex flex-col gap-2 mt-2">
            <select className="form-select" aria-label={t('Jenis komisi')} value={type} onChange={(e) => { setType(e.target.value as 'flat' | 'percentage' | ''); setValue(''); }}>
              <option value="">{t('Tanpa komisi')}</option>
              <option value="flat">{t('Nominal tetap per tagihan')}</option>
              <option value="percentage">{t('Persen dari nilai tagihan')}</option>
            </select>
            {type === 'flat' && <MoneyInput className="form-input" aria-label={t('Nominal tetap per tagihan')} inputMode="decimal" value={value} onChange={setValue} />}
            {type === 'percentage' && <input className="form-input" type="number" min={0} max={100} step="any" aria-label={t('Persen dari nilai tagihan')} value={value} onChange={(e) => setValue(e.target.value)} />}
            {type && (
              <select className="form-select" aria-label={t('Cara komisi dibayar')} value={payout} onChange={(e) => setPayout(e.target.value as 'payroll' | 'potong')}>
                <option value="payroll">{t('Dibayar bersama gaji')}</option>
                <option value="potong">{t('Dipotong langsung dari uang setoran')}</option>
              </select>
            )}
            <button className="btn btn-secondary" disabled={busy} onClick={() => send('PUT', { type: type || null, value: Number(value), payout }, t('Komisi disimpan.'))}>{t('Simpan')}</button>
            <div className="text-xs text-muted">{payout === 'potong' ? t('Komisi langsung mengurangi uang yang harus disetor. Bila cara bayarnya tidak disetor (masuk langsung ke ISP), komisinya dibayar bersama gaji.') : t('Komisi masuk ke insentif dan dibayar lewat penggajian (karyawan perlu profil gaji).')}</div>
          </div>
        </details>
      )}

      {message && <div role="status" className={`alert mt-2 ${message.ok ? 'alert-success' : 'alert-error'}`}>{t(message.text)}</div>}
    </div>
  );
}

const METHODS = [['tunai', 'Tunai'], ['transfer', 'Transfer'], ['qris', 'QRIS']] as const;

/** Some ISPs let collectors receive transfers or QRIS in their own name; others do not. */
function Rules({ methods, reload }: { methods: string[]; reload: () => Promise<void> }) {
  const { t } = useLanguage();
  const [failed, setFailed] = useState('');
  const save = async (next: string[]) => {
    setFailed('');
    try {
      const res = await apiFetch('/api/setoran', { method: 'PUT', body: JSON.stringify({ methods: next }) });
      if (!res.ok) throw new Error((await res.json()).error);
      await reload();
    } catch (err) {
      setFailed(errorMessage(err));
    }
  };
  return (
    <details className="card mb-3">
      <summary className="font-bold cursor-pointer">{t('Aturan setoran')}</summary>
      <div className="text-sm text-muted mt-2">{t('Pembayaran yang diterima karyawan dan harus disetorkan:')}</div>
      {METHODS.map(([value, label]) => (
        <label key={value} className="flex items-center gap-3 py-2">
          <input type="checkbox" className="w-5 h-5" disabled={value === 'tunai'} checked={methods.includes(value)}
            onChange={(e) => save(e.target.checked ? [...methods, value] : methods.filter((m) => m !== value))} />
          {t(label)}
        </label>
      ))}
      <div className="text-xs text-muted">{t('Berlaku untuk pembayaran sesudah diubah.')}</div>
      {failed && <div role="alert" className="alert alert-error mt-2">{t(failed)}</div>}
    </details>
  );
}

export default function DepositPage() {
  const { t, money, time, lang } = useLanguage();
  const [data, setData] = useState<Data | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/setoran');
      if (res.ok) setData(await res.json());
    } catch { /* the dashboard shows that loading failed */ }
  }, []);
  useEffect(() => afterEffect(load), [load]);

  if (!data) return <div className="text-center text-muted">{t('Memuat...')}</div>;

  return (
    <div className="mx-auto w-full max-w-[640px]">
      <p className="page-intro text-muted">{t('Uang pelanggan yang dipegang karyawan dan belum diserahkan ke ISP.')}</p>
      {data.manage && <Rules methods={data.methods} reload={load} />}
      {data.staff.length === 0 && <div className="card text-center text-muted">{t('Belum ada karyawan yang menerima pembayaran.')}</div>}
      {data.staff.map((row) => <StaffCard key={row.id} row={row} manage={data.manage} reload={load} />)}

      <h2 className="text-lg font-bold mt-3 mb-2">{t('Riwayat Setoran')}</h2>
      <div className="card">
        {data.deposits.length === 0 && <div className="text-center text-muted">{t('Belum ada setoran.')}</div>}
        {data.deposits.map((d) => (
          <div key={d.id} className="flex justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="font-semibold">{d.staff}</div>
              <div className="text-xs text-muted">{formatDate(d.createdAt, lang)} {time(d.createdAt)} · {t('Diterima oleh')} {d.receivedBy}{d.note ? ` · ${d.note}` : ''}</div>
            </div>
            <b>{money(d.amount)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
