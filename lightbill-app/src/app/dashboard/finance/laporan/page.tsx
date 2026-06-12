'use client';
import { useState } from 'react';
import Link from 'next/link';
import MonthlyMatrixReport from './components/MonthlyMatrixReport';
import DailyReportSummary from './components/DailyReportSummary';
import YearlyReport from './components/YearlyReport';

export default function LaporanKeuanganPage() {
  const [activeTab, setActiveTab] = useState<'monthly' | 'daily' | 'yearly'>('monthly');
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    // Current date in local Asia/Jakarta equivalent
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    const localISOTime = (new Date(now.getTime() - offset)).toISOString().slice(0, 10);
    return localISOTime;
  });

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setActiveTab('daily');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Back Button & Title Header */}
      <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <Link href="/dashboard/finance" className="btn btn-ghost" style={{ padding: '8px 12px', fontSize: '14px', textDecoration: 'none' }}>
          ← Kembali Ke Pembukuan
        </Link>
        <div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--foreground)' }}>📊 Laporan & Analitik Keuangan</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            Pantau arus kas harian, bulanan, dan tahunan serta bandingkan performa keuangan ISP secara presisi.
          </p>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="no-print" style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.08)', gap: '24px', paddingBottom: '4px' }}>
        <button
          onClick={() => setActiveTab('monthly')}
          style={{
            background: 'none',
            border: 'none',
            padding: '12px 4px',
            fontSize: '14px',
            fontWeight: activeTab === 'monthly' ? 'bold' : 'normal',
            color: activeTab === 'monthly' ? 'var(--primary)' : 'var(--muted)',
            borderBottom: activeTab === 'monthly' ? '2px solid var(--primary)' : '2px solid transparent',
            cursor: 'pointer',
            transition: 'all 0.2s',
          }}
        >
          📅 Bulanan (Matrix Kalender)
        </button>
        <button
          onClick={() => setActiveTab('daily')}
          style={{
            background: 'none',
            border: 'none',
            padding: '12px 4px',
            fontSize: '14px',
            fontWeight: activeTab === 'daily' ? 'bold' : 'normal',
            color: activeTab === 'daily' ? 'var(--primary)' : 'var(--muted)',
            borderBottom: activeTab === 'daily' ? '2px solid var(--primary)' : '2px solid transparent',
            cursor: 'pointer',
            transition: 'all 0.2s',
          }}
        >
          📆 Harian (Rincian Kas)
        </button>
        <button
          onClick={() => setActiveTab('yearly')}
          style={{
            background: 'none',
            border: 'none',
            padding: '12px 4px',
            fontSize: '14px',
            fontWeight: activeTab === 'yearly' ? 'bold' : 'normal',
            color: activeTab === 'yearly' ? 'var(--primary)' : 'var(--muted)',
            borderBottom: activeTab === 'yearly' ? '2px solid var(--primary)' : '2px solid transparent',
            cursor: 'pointer',
            transition: 'all 0.2s',
          }}
        >
          📈 Tahunan (Grafik Komparasi)
        </button>
      </div>

      {/* Render Active Tab Component */}
      <div className="laporan-content-wrapper">
        {activeTab === 'monthly' && <MonthlyMatrixReport onSelectDate={handleSelectDate} />}
        {activeTab === 'daily' && <DailyReportSummary selectedDate={selectedDate} setSelectedDate={setSelectedDate} />}
        {activeTab === 'yearly' && <YearlyReport />}
      </div>

    </div>
  );
}
