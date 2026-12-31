'use client';
import { intlLocale } from '@/lib/i18n';
import { useLanguage } from '@/components/LanguageProvider';
import { compactMoney, money } from '@/lib/isp-money';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';
import { ispDate } from '@/lib/isp-zone';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

interface MonthDataItem {
  monthName: string;
  income: number;
  expense: number;
  profit: number;
}

interface SummaryData {
  total_income: number;
  total_expense: number;
  total_profit: number;
}


interface ChartTooltipProps {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string | number;
}

// Custom Tooltip component for a premium look
function CustomTooltip({ active, payload, label }: ChartTooltipProps) {
  if (active && payload && payload.length) {
    return (
      <div style={{
        backgroundColor: 'var(--card-bg, #1a1a24)',
        border: '1px solid rgba(255,255,255,0.1)',
        padding: '12px',
        borderRadius: 'var(--radius-md, 8px)',
        boxShadow: '0 4px 20px rgba(0,0,0,0.3)'
      }}>
        <p style={{ margin: '0 0 8px 0', fontWeight: 'bold', fontSize: '14px' }}>{label}</p>
        {payload.map((p) => (
          <p key={p.name} style={{ margin: '4px 0', fontSize: '12px', color: p.color, display: 'flex', justifyContent: 'space-between', gap: '20px' }}>
            <span>{p.name}:</span>
            <span style={{ fontWeight: 'bold' }}>{money(p.value ?? 0)}</span>
          </p>
        ))}
      </div>
    );
  }
  return null;
}

export default function YearlyReport() {
  const { t, lang } = useLanguage();
  const [year, setYear] = useState(() => ispDate().year);
  const [data, setData] = useState<MonthDataItem[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    total_income: 0,
    total_expense: 0,
    total_profit: 0,
  });
  const [loading, setLoading] = useState(false);

  const latestLoad = useRef(0); // an earlier period's answer can arrive last
  const fetchYearlyData = async (y: number) => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/finance/report/yearly?year=${y}`);
      if (res.ok) {
        const json = await res.json();
        if (load !== latestLoad.current) return;
        setData(json.data || []);
        setSummary(json.summary || {
          total_income: 0,
          total_expense: 0,
          total_profit: 0,
        });
      }
    } catch (err) {
      console.error('Error fetching yearly report:', err);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };


  const handlePrevYear = () => {
    setYear(prev => prev - 1);
  };

  const handleNextYear = () => {
    setYear(prev => prev + 1);
  };


  const reloadOnYear = useEffectEvent(() => {
    fetchYearlyData(year);
  });
  useEffect(() => afterEffect(reloadOnYear), [year]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Year Selection Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', background: 'var(--glass-bg)', padding: '16px', borderRadius: 'var(--radius-md)' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t('📊 Analisis Tahunan')}</h3>
          <p className="text-xs text-muted" style={{ margin: '4px 0 0 0' }}>{t('Perbandingan Pendapatan, Pengeluaran & Laba Bersih Tahun {year}', { year })}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="btn btn-ghost" onClick={handlePrevYear} style={{ fontSize: '18px', padding: '6px 12px' }}>‹</button>
          <span style={{ fontSize: '16px', fontWeight: 800 }}>{t('Tahun {year}', { year })}</span>
          <button className="btn btn-ghost" onClick={handleNextYear} style={{ fontSize: '18px', padding: '6px 12px' }}>›</button>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <span>{t('Memuat data grafik tahunan...')}</span>
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px' }}>
            <div className="card" style={{ borderLeft: '4px solid var(--success)' }}>
              <div className="text-xs text-muted">{t('Total Pendapatan ({year})', { year })}</div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--success)', marginTop: '4px' }}>{money(summary.total_income)}</div>
            </div>
            
            <div className="card" style={{ borderLeft: '4px solid var(--error)' }}>
              <div className="text-xs text-muted">{t('Total Pengeluaran ({year})', { year })}</div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--error)', marginTop: '4px' }}>{money(summary.total_expense)}</div>
            </div>

            <div className="card" style={{ borderLeft: '4px solid var(--primary)' }}>
              <div className="text-xs text-muted">{t('Laba Bersih ({year})', { year })}</div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: summary.total_profit >= 0 ? 'var(--success)' : 'var(--error)', marginTop: '4px' }}>
                {money(summary.total_profit)}
              </div>
            </div>
          </div>

          {/* Chart Card */}
          <div className="card" style={{ padding: '24px 20px 20px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800 }}>{t('📈 Grafik Pertumbuhan Bulanan')}</h4>
            
            <div style={{ width: '100%', height: '350px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.map((d, i) => ({ ...d, monthName: new Intl.DateTimeFormat(intlLocale(lang), { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, i, 15))) }))}
                  margin={{
                    top: 10,
                    right: 10,
                    left: 20,
                    bottom: 5,
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="monthName" stroke="var(--muted, #888)" fontSize={11} />
                  <YAxis stroke="var(--muted, #888)" fontSize={11} tickFormatter={(val) => compactMoney(val)} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="income" name="Pendapatan" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expense" name="Pengeluaran" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name="Laba Bersih" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

    </div>
  );
}
