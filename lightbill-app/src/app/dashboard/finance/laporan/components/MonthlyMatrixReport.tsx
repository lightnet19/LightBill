'use client';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';

interface DayData {
  day: number;
  date: string;
  income_cash: number;
  income_transfer: number;
  expense: number;
  net: number;
}

interface SummaryData {
  total_income_cash: number;
  total_income_transfer: number;
  total_expense: number;
  total_net: number;
}

interface MonthlyMatrixReportProps {
  onSelectDate: (dateStr: string) => void;
}

export default function MonthlyMatrixReport({ onSelectDate }: MonthlyMatrixReportProps) {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1); // 1-indexed
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<DayData[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    total_income_cash: 0,
    total_income_transfer: 0,
    total_expense: 0,
    total_net: 0,
  });

  const [showCash, setShowCash] = useState(true);
  const [showTransfer, setShowTransfer] = useState(true);

  const latestLoad = useRef(0); // an earlier period's answer can arrive last
  const fetchMonthlyData = async (y: number, m: number) => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const monthStr = `${y}-${String(m).padStart(2, '0')}`;
      const res = await apiFetch(`/api/finance/report/monthly?month=${monthStr}`);
      if (res.ok) {
        const json = await res.json();
        if (load !== latestLoad.current) return;
        setData(json.data || []);
        setSummary(json.summary || {
          total_income_cash: 0,
          total_income_transfer: 0,
          total_expense: 0,
          total_net: 0,
        });
      }
    } catch (err) {
      console.error('Error fetching monthly report:', err);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };

  const handlePrevMonth = () => {
    if (currentMonth === 1) {
      setCurrentMonth(12);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 12) {
      setCurrentMonth(1);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  // Calendar rendering helpers
  const daysInWeek = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  
  // Calculate first day of the month offset (0 = Mon, 6 = Sun)
  const firstDay = new Date(currentYear, currentMonth - 1, 1);
  let startOffset = firstDay.getDay(); // 0 is Sun, 1 is Mon...
  startOffset = startOffset === 0 ? 6 : startOffset - 1; // Align to Mon-Sun

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(val);
  };

  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const handlePrint = () => {
    window.print();
  };

  const reloadOnCurrentYearCurrentMonth = useEffectEvent(() => {
    fetchMonthlyData(currentYear, currentMonth);
  });
  useEffect(() => afterEffect(reloadOnCurrentYearCurrentMonth), [currentYear, currentMonth]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Control panel & summary cards (hidden when printing) */}
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', background: 'var(--glass-bg)', padding: '16px', borderRadius: 'var(--radius-md)' }}>
        
        {/* Navigation */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="btn btn-ghost" onClick={handlePrevMonth} style={{ fontSize: '18px', padding: '6px 12px' }}>‹</button>
          <span style={{ fontSize: '16px', fontWeight: 800, minWidth: '150px', textAlign: 'center' }}>
            {monthNames[currentMonth - 1]} {currentYear}
          </span>
          <button className="btn btn-ghost" onClick={handleNextMonth} style={{ fontSize: '18px', padding: '6px 12px' }}>›</button>
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px' }}>
            <input type="checkbox" checked={showCash} onChange={e => setShowCash(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
            💵 Tunai (Cash)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px' }}>
            <input type="checkbox" checked={showTransfer} onChange={e => setShowTransfer(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
            💳 Transfer / QRIS
          </label>
        </div>

        {/* Export Button */}
        <div>
          <button className="btn btn-primary" onClick={handlePrint} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            🖨️ Cetak / Simpan PDF
          </button>
        </div>
      </div>

      {/* Financial Performance KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <div className="card" style={{ padding: '14px 18px', borderLeft: '4px solid var(--success)' }}>
          <div className="text-xs text-muted">Total Pendapatan</div>
          <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--success)', marginTop: '4px' }}>
            {formatRupiah((showCash ? summary.total_income_cash : 0) + (showTransfer ? summary.total_income_transfer : 0))}
          </div>
          <div className="text-xs text-muted" style={{ marginTop: '4px', fontSize: '10px' }}>
            {showCash && `Tunai: ${formatRupiah(summary.total_income_cash)}`}
            {showCash && showTransfer && ' | '}
            {showTransfer && `Transfer: ${formatRupiah(summary.total_income_transfer)}`}
          </div>
        </div>
        
        <div className="card" style={{ padding: '14px 18px', borderLeft: '4px solid var(--error)' }}>
          <div className="text-xs text-muted">Total Pengeluaran</div>
          <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--error)', marginTop: '4px' }}>
            {formatRupiah(summary.total_expense)}
          </div>
        </div>

        <div className="card" style={{ padding: '14px 18px', borderLeft: '4px solid var(--primary)' }}>
          <div className="text-xs text-muted">Laba Bersih (Net)</div>
          <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--foreground)', marginTop: '4px' }}>
            <span style={{ color: ((showCash ? summary.total_income_cash : 0) + (showTransfer ? summary.total_income_transfer : 0) - summary.total_expense) >= 0 ? 'var(--success)' : 'var(--error)' }}>
              {formatRupiah((showCash ? summary.total_income_cash : 0) + (showTransfer ? summary.total_income_transfer : 0) - summary.total_expense)}
            </span>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="card" style={{ padding: '16px', overflowX: 'auto' }}>
        <h3 className="print-only-title" style={{ display: 'none', margin: '0 0 16px 0', fontSize: '18px', fontWeight: 900, textAlign: 'center' }}>
          LAPORAN KAS BULANAN: {monthNames[currentMonth - 1].toUpperCase()} {currentYear}
        </h3>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <span>Memuat data laporan keuangan...</span>
          </div>
        ) : (
          <div style={{ minWidth: '700px' }}>
            {/* Days of week header */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px', marginBottom: '8px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '8px' }}>
              {daysInWeek.map(dayName => (
                <div key={dayName} style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '12px', color: 'var(--muted)' }}>
                  {dayName}
                </div>
              ))}
            </div>

            {/* Calendar days grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px' }}>
              {/* Render offset cells */}
              {Array.from({ length: startOffset }).map((_, idx) => (
                <div key={`offset-${idx}`} style={{ background: 'rgba(255,255,255,0.01)', borderRadius: 'var(--radius-sm)', minHeight: '80px', border: '1px dashed rgba(255,255,255,0.03)' }}></div>
              ))}

              {/* Render day cells */}
              {data.map(day => {
                const income = (showCash ? day.income_cash : 0) + (showTransfer ? day.income_transfer : 0);
                const dayNet = income - day.expense;
                const isToday = today.getDate() === day.day && today.getMonth() + 1 === currentMonth && today.getFullYear() === currentYear;

                return (
                  <div
                    key={day.day}
                    onClick={() => onSelectDate(day.date)}
                    className="calendar-cell"
                    style={{
                      background: isToday ? 'rgba(99, 102, 241, 0.08)' : 'rgba(255,255,255,0.02)',
                      border: isToday ? '1px solid var(--primary)' : '1px solid rgba(255,255,255,0.05)',
                      borderRadius: 'var(--radius-sm)',
                      minHeight: '85px',
                      padding: '8px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      transition: 'transform 0.15s ease, border-color 0.15s ease',
                    }}
                  >
                    {/* Day number */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{
                        fontSize: '13px',
                        fontWeight: 'bold',
                        color: isToday ? 'var(--primary)' : 'var(--foreground)',
                        background: isToday ? 'rgba(99, 102, 241, 0.2)' : 'transparent',
                        borderRadius: '50%',
                        width: '22px',
                        height: '22px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                        {day.day}
                      </span>
                      <span className="cell-action-icon text-muted" style={{ fontSize: '10px', opacity: 0 }}>🔍</span>
                    </div>

                    {/* Financial details inside cell */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '6px' }}>
                      {income > 0 && (
                        <div style={{ fontSize: '10px', color: 'var(--success)', fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          +{formatRupiah(income)}
                        </div>
                      )}
                      {day.expense > 0 && (
                        <div style={{ fontSize: '10px', color: 'var(--error)', fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          -{formatRupiah(day.expense)}
                        </div>
                      )}
                      {(income > 0 || day.expense > 0) && (
                        <div
                          style={{
                            fontSize: '9px',
                            marginTop: '2px',
                            padding: '1px 4px',
                            borderRadius: '2px',
                            background: dayNet >= 0 ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                            color: dayNet >= 0 ? 'var(--success)' : 'var(--error)',
                            textAlign: 'right',
                            fontWeight: '600'
                          }}
                        >
                          = {formatRupiah(dayNet)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Global CSS for Print and hover styles */}
      <style jsx global>{`
        .calendar-cell:hover {
          transform: translateY(-2px);
          border-color: var(--primary) !important;
          box-shadow: 0 4px 12px rgba(0,0,0,0.1);
        }
        .calendar-cell:hover .cell-action-icon {
          opacity: 1 !important;
        }
        @media print {
          body {
            background: white !important;
            color: black !important;
          }
          .no-print {
            display: none !important;
          }
          .card {
            border: 1px solid #ccc !important;
            box-shadow: none !important;
            background: transparent !important;
          }
          .print-only-title {
            display: block !important;
          }
          .calendar-cell {
            border: 1px solid #ddd !important;
            background: transparent !important;
          }
        }
      `}</style>
    </div>
  );
}
