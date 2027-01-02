'use client';
import { intlLocale } from '@/lib/i18n';
import { useLanguage } from '@/components/LanguageProvider';
import { ispCurrency, money } from '@/lib/isp-money';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';
import { zoned } from '@/lib/isp-zone';

interface DailySummaryProps {
  selectedDate: string;
  setSelectedDate: (dateStr: string) => void;
}

interface TransactionItem {
  id: string;
  type: 'income' | 'expense';
  source: string;
  name: string;
  detail: string;
  amount: number;
  method: string;
  date: string;
}

interface SummaryData {
  totalInvoiceIncome: number;
  totalHotspotIncome: number;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
  newCustomersCount: number;
  suspendedCustomersCount: number;
  paidInvoicesCount: number;
}

export default function DailyReportSummary({ selectedDate, setSelectedDate }: DailySummaryProps) {
  const { t, lang } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<SummaryData>({
    totalInvoiceIncome: 0,
    totalHotspotIncome: 0,
    totalIncome: 0,
    totalExpense: 0,
    netProfit: 0,
    newCustomersCount: 0,
    suspendedCustomersCount: 0,
    paidInvoicesCount: 0,
  });
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);

  const latestLoad = useRef(0); // an earlier period's answer can arrive last
  const fetchDailyData = async (dateStr: string) => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/finance/report/daily?date=${dateStr}`);
      if (res.ok) {
        const json = await res.json();
        if (load !== latestLoad.current) return;
        setSummary(json.summary || {
          totalInvoiceIncome: 0,
          totalHotspotIncome: 0,
          totalIncome: 0,
          totalExpense: 0,
          netProfit: 0,
          newCustomersCount: 0,
          suspendedCustomersCount: 0,
          paidInvoicesCount: 0,
        });
        setTransactions(json.transactions || []);
      }
    } catch (err) {
      console.error('Error fetching daily report:', err);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };


  const formatDateIndo = (dateStr: string) => {
    try {
      return new Intl.DateTimeFormat(intlLocale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(dateStr));
    } catch {
      return dateStr;
    }
  };

  const reloadOnSelectedDate = useEffectEvent(() => {
    if (selectedDate) {
      fetchDailyData(selectedDate);
    }
  });
  useEffect(() => afterEffect(reloadOnSelectedDate), [selectedDate]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Date Picker Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', background: 'var(--glass-bg)', padding: '16px', borderRadius: 'var(--radius-md)' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t('📅 Detail Kinerja Harian')}</h3>
          <p className="text-xs text-muted" style={{ margin: '4px 0 0 0' }}>{formatDateIndo(selectedDate)}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className="text-sm">{t('Pilih Tanggal:')}</span>
          <input
            type="date"
            className="form-input"
            style={{ width: '170px', padding: '6px 12px' }}
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <span>{t('Memuat ringkasan laporan harian...')}</span>
        </div>
      ) : (
        <>
          {/* Daily KPIs grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px' }}>
            
            {/* Net profit KPI */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '4px solid var(--primary)' }}>
              <div className="text-xs text-muted">{t('Laba Bersih Harian')}</div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: summary.netProfit >= 0 ? 'var(--success)' : 'var(--error)' }}>
                {money(summary.netProfit)}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--muted)' }}>{t('Masuk: {totalIncome} | Keluar: {totalExpense}', { totalIncome: money(summary.totalIncome), totalExpense: money(summary.totalExpense) })}
              </div>
            </div>

            {/* Incomes break down */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '4px solid var(--success)' }}>
              <div className="text-xs text-muted">{t('Pendapatan Masuk')}</div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--success)' }}>
                {money(summary.totalIncome)}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--muted)' }}>{t('PPPoE: {totalInvoiceIncome} | Hotspot: {totalHotspotIncome}', { totalInvoiceIncome: money(summary.totalInvoiceIncome), totalHotspotIncome: money(summary.totalHotspotIncome) })}
              </div>
            </div>

            {/* Customers growth & suspend logs */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '4px solid var(--warning)' }}>
              <div className="text-xs text-muted">{t('Operasional & Layanan')}</div>
              <div style={{ display: 'flex', gap: '16px', marginTop: '4px' }}>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 900 }}>{summary.newCustomersCount}</div>
                  <div style={{ fontSize: '9px', color: 'var(--muted)' }}>{t('Pasang Baru')}</div>
                </div>
                <div style={{ borderLeft: '1px solid rgba(255,255,255,0.1)', paddingLeft: '16px' }}>
                  <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--error)' }}>{summary.suspendedCustomersCount}</div>
                  <div style={{ fontSize: '9px', color: 'var(--muted)' }}>{t('Diisolir Baru')}</div>
                </div>
                <div style={{ borderLeft: '1px solid rgba(255,255,255,0.1)', paddingLeft: '16px' }}>
                  <div style={{ fontSize: '18px', fontWeight: 900 }}>{summary.paidInvoicesCount}</div>
                  <div style={{ fontSize: '9px', color: 'var(--muted)' }}>{t('Invoice Lunas')}</div>
                </div>
              </div>
            </div>

          </div>

          {/* Daily Transaction Ledger table */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800 }}>{t('🧾 Rincian Aliran Kas & Transaksi Harian')}</h3>
            
            <div className="table-container" style={{ overflowX: 'auto' }}>
              <table className="keep-table data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>{t('Waktu')}</th>
                    <th>{t('Tipe')}</th>
                    <th>{t('Sumber')}</th>
                    <th>{t('Nama Kontak / Item')}</th>
                    <th>{t('Metode')}</th>
                    <th style={{ textAlign: 'right' }}>{t('Jumlah ({ispCurrency})', { ispCurrency: ispCurrency() })}</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center text-muted" style={{ padding: '40px 0' }}>{t('Tidak ada aktivitas transaksi pada tanggal ini.')}</td>
                    </tr>
                  ) : (
                    transactions.map((tx, idx) => {
                      const timeStr = new Intl.DateTimeFormat(intlLocale(lang), zoned({ hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })).format(new Date(tx.date));
                      return (
                        <tr key={tx.id || idx}>
                          <td><code style={{ fontSize: '11px' }}>{timeStr}</code></td>
                          <td>
                            <span
                              style={{
                                fontSize: '10px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontWeight: 'bold',
                                background: tx.type === 'income' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                color: tx.type === 'income' ? 'var(--success)' : 'var(--error)',
                              }}
                            >
                              {tx.type === 'income' ? t('Masuk') : t('Keluar')}
                            </span>
                          </td>
                          <td><span className="text-xs">{tx.source}</span></td>
                          <td>
                            <div style={{ fontWeight: 'bold' }}>{tx.name}</div>
                            {tx.detail && <span className="text-xs text-muted">{tx.detail}</span>}
                          </td>
                          <td><span className="text-xs text-muted">💳 {tx.method}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 'bold', color: tx.type === 'income' ? 'var(--success)' : 'var(--error)' }}>
                            {tx.type === 'income' ? '+' : '-'}{money(tx.amount)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

    </div>
  );
}
