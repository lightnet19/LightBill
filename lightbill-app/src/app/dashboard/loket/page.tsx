'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import MoneyInput from '@/components/MoneyInput';
import { useLanguage } from '@/components/LanguageProvider';
import { apiFetch, formatDate } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { afterEffect } from '@/lib/after-effect';
import { fromUnits, toUnits } from '@/lib/money';
import { ispCurrency } from '@/lib/isp-money';
import { useStoredUser } from '@/lib/use-stored-user';
import type { CounterCustomer, CounterMethod, Receipt } from '@/lib/counter';

interface Takings { totals: Record<string, number>; receipts: Receipt[] }
interface Done {
  receipt: Receipt;
  /** Absent when an earlier receipt is shown again. */
  payment?: { received: number; change: number; sent: string; alreadyPaid: number };
}

const METHODS: { value: CounterMethod; label: string; icon: string }[] = [
  { value: 'tunai', label: 'Tunai', icon: '💵' },
  { value: 'transfer', label: 'Transfer', icon: '🏦' },
  { value: 'qris', label: 'QRIS', icon: '📱' },
];

const SENT_TEXT: Record<string, string> = {
  whatsapp: 'Struk terkirim ke WhatsApp pelanggan.',
  telegram: 'Struk terkirim ke Telegram pelanggan.',
  email: 'Struk terkirim ke email pelanggan.',
  pending: 'Struk sedang dikirim.',
  none: 'Struk belum terkirim ke pelanggan. Cetak struknya.',
};

/** Round sums a customer is likely to hand over for this amount. */
function cashSuggestions(total: number, currency: string): number[] {
  const units = toUnits(total, currency);
  if (units <= 0) return [];
  const size = 10 ** Math.floor(Math.log10(units));
  const rounded = [size / 2, size, size * 5].map((step) => Math.ceil(units / step) * step);
  return [...new Set(rounded)].filter((n) => n > units).map((n) => fromUnits(n, currency));
}

export default function CounterPage() {
  const { t, money, period, time, date, lang } = useLanguage();
  const user = useStoredUser();
  const [query, setQuery] = useState('');
  // A card elsewhere may send the cashier here for one customer (?q=name).
  useEffect(() => afterEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('q');
    if (asked) setQuery(asked);
  }), []);
  const [customers, setCustomers] = useState<CounterCustomer[]>([]);
  const [more, setMore] = useState(false);
  const [today, setToday] = useState<Takings>({ totals: {}, receipts: [] });
  const [loading, setLoading] = useState(true);
  const [showToday, setShowToday] = useState(false);
  const [selected, setSelected] = useState<CounterCustomer | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [method, setMethod] = useState<CounterMethod>('tunai');
  const [received, setReceived] = useState('');
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const asked = useRef(0);

  const load = useCallback(async (q: string) => {
    const nr = ++asked.current;
    try {
      const res = await apiFetch(`/api/loket?q=${encodeURIComponent(q.trim())}&lang=${lang}`);
      const data = await res.json();
      // Only the answer to what is in the box now.
      if (nr !== asked.current || !res.ok) return;
      setCustomers(data.customers);
      setMore(data.more);
      setToday(data.today);
    } catch { /* the dashboard shows that loading failed */ } finally {
      if (nr === asked.current) setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (!query) return afterEffect(() => load(''));
    const timer = setTimeout(() => load(query), 300);
    return () => clearTimeout(timer);
  }, [query, load]);

  const open = (customer: CounterCustomer) => {
    setSelected(customer);
    setChecked(customer.bills.map((b) => b.id));
    setMethod('tunai');
    setReceived('');
    setError('');
  };

  const bills = selected?.bills.filter((b) => checked.includes(b.id)) ?? [];
  const total = bills.reduce((sum, b) => sum + b.total, 0);
  const cash = received === '' ? total : Number(received);
  const short = method === 'tunai' && cash < total;

  const pay = async () => {
    if (!selected || bills.length === 0 || short) return;
    setPaying(true);
    setError('');
    try {
      const res = await apiFetch('/api/loket', {
        method: 'POST',
        body: JSON.stringify({ customerId: selected.id, invoiceIds: bills.map((b) => b.id), total, method, received: method === 'tunai' ? cash : total, lang }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setDone({ receipt: data.receipt, payment: data });
        setSelected(null);
        setQuery('');
        load('');
      } else {
        setError(t(data.error || '') || t('Gagal mencatat pembayaran.'));
        if (res.status === 409) {
          setSelected(null);
          load(query);
          alert(t(data.error || ''));
        }
      }
    } catch (err) {
      setError(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setPaying(false);
    }
  };

  if (done) {
    const { receipt, payment } = done;
    const methodLabel = METHODS.find((m) => m.value === receipt.method)?.label ?? receipt.method;
    return (
      <div className="mx-auto w-full max-w-[560px]">
        {payment && (
          <div className="card mb-3 text-center no-print" role="status">
            <div className="text-4xl">✅</div>
            <div className="font-bold">{t('Pembayaran diterima')}</div>
            {payment.change > 0 && (
              <>
                <div className="text-sm text-muted mt-2">{t('Kembalian')}</div>
                <div className="text-3xl font-extrabold text-success">{money(payment.change)}</div>
              </>
            )}
            <div className="text-sm text-muted mt-2">{t(SENT_TEXT[payment.sent] ?? SENT_TEXT.none)}</div>
            {payment.alreadyPaid > 0 && (
              <div className="alert alert-error mt-2">{t('Sebagian tagihan sudah dibayar lewat jalan lain. Struk ini hanya memuat yang Anda terima; kembalikan sisanya.')}</div>
            )}
          </div>
        )}

        <div className="card print-area mx-auto max-w-[320px] font-mono text-sm">
          <div className="text-center font-bold">{user?.tenantName}</div>
          <div className="text-center">{t('Tanda Terima Pembayaran')}</div>
          <hr />
          <div>{date(receipt.paidAt)} {time(receipt.paidAt)}</div>
          <div>{t('Pelanggan')}: {receipt.customer}</div>
          <div>{t('Kasir')}: {receipt.cashier}</div>
          <hr />
          {receipt.bills.map((b) => (
            <div key={b.id} className="mb-2">
              <div className="flex justify-between gap-2"><span>{period(b.period)}</span><b>{money(b.total)}</b></div>
              <div>{b.code}</div>
              {b.lines.map((line) => <div key={line.label} className="flex justify-between gap-2 text-xs"><span>{line.label}</span><span>{line.text}</span></div>)}
            </div>
          ))}
          <hr />
          <div className="flex justify-between gap-2 font-bold"><span>{t('Total')}</span><span>{money(receipt.total)}</span></div>
          <div className="flex justify-between gap-2"><span>{t('Metode')}</span><span>{t(methodLabel)}</span></div>
          {payment && receipt.method === 'tunai' && (
            <>
              <div className="flex justify-between gap-2"><span>{t('Uang diterima')}</span><span>{money(payment.received)}</span></div>
              <div className="flex justify-between gap-2"><span>{t('Kembalian')}</span><span>{money(payment.change)}</span></div>
            </>
          )}
          <div className="text-center font-bold mt-2">{t('LUNAS')}</div>
        </div>

        <div className="flex flex-col gap-2 mt-3 no-print">
          <button className="btn btn-secondary py-3" onClick={() => window.print()}>🖨️ {t('Cetak Struk')}</button>
          <button className="btn btn-primary py-3" onClick={() => setDone(null)}>{payment ? t('Pelanggan berikutnya') : t('Kembali')}</button>
        </div>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="mx-auto w-full max-w-[560px]">
        <button className="btn btn-ghost btn-sm mb-3" onClick={() => setSelected(null)}>← {t('Kembali')}</button>
        <div className="card mb-3">
          <div className="text-lg font-bold">{selected.name}</div>
          <div className="text-sm text-muted">{selected.pppoeUser || selected.phone || '-'}</div>
          {selected.status === 'isolir' && <span className="badge badge-isolir mt-2">{t('Terisolir')}</span>}
        </div>

        {selected.bills.length === 0 ? (
          <div className="card text-center text-muted">{t('Tidak ada tunggakan.')}</div>
        ) : (
          <>
            <div className="card mb-3">
              {selected.bills.map((b) => (
                <label key={b.id} className="flex items-center gap-3 py-2 cursor-pointer">
                  <input
                    type="checkbox" className="w-5 h-5"
                    checked={checked.includes(b.id)}
                    onChange={(e) => { setChecked(e.target.checked ? [...checked, b.id] : checked.filter((id) => id !== b.id)); setReceived(''); }}
                  />
                  <span className="flex-1">
                    <span className="block font-semibold">{period(b.period)}</span>
                    <span className={`block text-xs ${b.overdue ? 'text-warning' : 'text-muted'}`}>{b.code} · {t('Jatuh Tempo')} {formatDate(b.dueDate, lang)}</span>
                  </span>
                  <b>{money(b.total)}</b>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 mb-3" role="group" aria-label={t('Metode Pembayaran')}>
              {METHODS.map((m) => (
                <button key={m.value} className={`btn py-3 ${method === m.value ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={method === m.value} onClick={() => setMethod(m.value)}>
                  {m.icon} {t(m.label)}
                </button>
              ))}
            </div>

            {method === 'tunai' && (
              <div className="card mb-3">
                <label className="form-label" htmlFor="received">{t('Uang diterima')}</label>
                <MoneyInput id="received" className="form-input text-xl font-bold" inputMode="decimal" placeholder={String(toUnits(total, ispCurrency()))} value={received} onChange={setReceived} />
                <div className="flex flex-wrap gap-2 mt-2">
                  <button className="btn btn-secondary btn-sm" onClick={() => setReceived('')}>{t('Uang pas')}</button>
                  {cashSuggestions(total, ispCurrency()).map((n) => (
                    <button key={n} className="btn btn-secondary btn-sm" onClick={() => setReceived(String(n))}>{money(n)}</button>
                  ))}
                </div>
                <div className="flex justify-between mt-3">
                  <span>{short ? t('Kurang') : t('Kembalian')}</span>
                  <b className={short ? 'text-danger' : 'text-success'}>{money(Math.abs(cash - total))}</b>
                </div>
              </div>
            )}

            {error && <div className="alert alert-error mb-3" role="alert">{error}</div>}
            <button className="btn btn-success w-full py-4 text-base" disabled={paying || bills.length === 0 || short} onClick={pay}>
              {paying ? t('Memproses...') : method === 'tunai' ? t('Terima Tunai {amount}', { amount: money(total) }) : t('Terima {amount}', { amount: money(total) })}
            </button>
          </>
        )}
      </div>
    );
  }

  const others = Object.entries(today.totals).filter(([m]) => m !== 'tunai');
  return (
    <div className="mx-auto w-full max-w-[560px]">
      <div className="card mb-3">
        <div className="text-sm text-muted">{t('Uang tunai yang Anda terima hari ini')}</div>
        <div className="text-3xl font-extrabold">{money(today.totals.tunai ?? 0)}</div>
        {others.map(([m, sum]) => (
          <div key={m} className="text-sm text-muted">{t(METHODS.find((x) => x.value === m)?.label ?? m)}: {money(sum)}</div>
        ))}
        {today.receipts.length > 0 && (
          <button className="btn btn-ghost btn-sm mt-2" aria-expanded={showToday} onClick={() => setShowToday(!showToday)}>
            {showToday ? t('Tutup daftar') : t('Lihat {n} transaksi', { n: today.receipts.length })}
          </button>
        )}
        {showToday && today.receipts.map((r) => (
          <button key={`${r.paidAt} ${r.customer} ${r.method}`} className="btn btn-ghost w-full justify-between mt-2" onClick={() => setDone({ receipt: r })}>
            <span className="truncate">{time(r.paidAt)} · {r.customer}</span>
            <b>{money(r.total)}</b>
          </button>
        ))}
      </div>

      <input
        type="search" className="form-input text-base mb-3" autoFocus
        aria-label={t('Cari pelanggan')} placeholder={t('Cari nama, nomor HP, PPPoE, atau no. invoice...')}
        value={query} onChange={(e) => setQuery(e.target.value)}
      />

      {loading ? (
        <div className="card text-center text-muted">{t('Memuat...')}</div>
      ) : customers.length === 0 ? (
        <div className="card text-center text-muted">{query ? t('Pelanggan tidak ditemukan.') : t('Tidak ada tagihan yang belum dibayar.')}</div>
      ) : (
        customers.map((c) => (
          <button key={c.id} className="card w-full text-left flex items-center gap-3 mb-2 cursor-pointer text-foreground" onClick={() => open(c)}>
            <span className="flex-1 min-w-0">
              <span className="block font-bold truncate">{c.name}</span>
              <span className="block text-xs text-muted truncate">{c.pppoeUser || c.phone || '-'}</span>
              {c.status === 'isolir' && <span className="badge badge-isolir">{t('Terisolir')}</span>}
            </span>
            <span className="text-right">
              {c.bills.length > 0 ? (
                <>
                  <b className="block">{money(c.total)}</b>
                  <span className={`text-xs ${c.bills.some((b) => b.overdue) ? 'text-warning' : 'text-muted'}`}>{t('{n} tagihan', { n: c.bills.length })}</span>
                </>
              ) : (
                <span className="text-xs text-success">{t('Tidak ada tunggakan.')}</span>
              )}
            </span>
          </button>
        ))
      )}
      {more && <div className="text-center text-sm text-muted">{t('Masih ada pelanggan lain. Ketik di kotak cari.')}</div>}
    </div>
  );
}
