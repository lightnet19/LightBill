'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useState } from 'react';
import { apiFetch, timeAgo } from '@/lib/api';
import HomeMenu from '@/components/HomeMenu';
import PushSetting from '@/components/PushSetting';
import { Action, can } from '@/lib/permissions';
import { useStoredUser } from '@/lib/use-stored-user';

interface DashboardData {
  kpi: { totalCustomers: number; activeCustomers: number; isolirCustomers: number; nonaktifCustomers: number; totalRouters: number; onlineRouters: number; offlineRouters: number; revenue: number | null; tunggakan: number | null; paidInvoices: number; unpaidInvoices: number; };
  customersByPackage: { packageName: string; count: number }[];
  /** Null for those who may not read the activity log. */
  recentLogs: { id: string; action: string; detail: string; staffName: string; staffRole: string; createdAt: string }[] | null;
  activeOutages?: { id: string; customerId: string; customerName: string; pppoeUser: string; phone: string; subject: string; status: string; priority: string; createdAt: string }[];
}

const ACTION_COLORS: Record<string, string> = {
  login: 'var(--info)', customer_create: 'var(--success)', payment_record: 'var(--success)',
  router_check: 'var(--primary)', isolir: 'var(--warning)', invoice_generate: 'var(--purple)',
  broadcast: 'var(--info)', sync: 'var(--primary)',
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const { lang, t, money } = useLanguage();
  const staff = useStoredUser();
  // Router status means nothing to someone who only takes money.
  const seesNetwork = !staff || can(staff, Action.MONITOR_NETWORK);

  useEffect(() => {
    apiFetch('/api/dashboard').then(r => (r.ok ? r.json() : null)).then(d => { setData(d); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-center text-muted" style={{ padding: '60px' }}>{t('Memuat dashboard...')}</div>;
  if (!data) return <div className="text-center text-danger" style={{ padding: '60px' }}>{t('Gagal memuat data')}</div>;

  const { kpi, activeOutages = [] } = data;
  const share = (count: number) => (kpi.totalCustomers ? (count / kpi.totalCustomers) * 100 : 0);

  return (
    <div className="animate-in">
      <PushSetting />
      {/* Outage Warning Banner */}
      {activeOutages.length > 0 && (
        <div className="card mb-6" style={{ 
          borderLeft: '4px solid var(--danger)', 
          background: 'rgba(239, 68, 68, 0.08)',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '24px' }}>🚨</span>
            <div>
              <h4 style={{ color: 'var(--danger)', fontWeight: 700, margin: 0, fontSize: '14px' }}>
                {t('Laporan Gangguan Aktif ({n} tiket)', { n: activeOutages.length })}
              </h4>
              <p className="text-xs text-muted" style={{ margin: '4px 0 0 0' }}>
                {t('Pelanggan sedang mengalami kendala teknis. Mohon segera respon dan tugaskan teknisi.')}
              </p>
            </div>
          </div>
          <a href="/dashboard/tickets" className="btn btn-danger btn-sm" style={{ textDecoration: 'none' }}>
            {t('Tinjau Tiket Gangguan')}
          </a>
        </div>
      )}

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card" style={{ '--kpi-color': 'var(--primary)' } as React.CSSProperties}>
          <div className="kpi-icon" style={{ background: 'var(--primary-glow)', color: 'var(--primary)' }}>
            <span style={{ fontSize: '20px' }}>👥</span>
          </div>
          <div className="kpi-info">
            <div className="kpi-label">{t('Total Pelanggan')}</div>
            <div className="kpi-value">{kpi.totalCustomers}</div>
            <div className="kpi-change up">● {t('{n} aktif', { n: kpi.activeCustomers })}</div>
          </div>
        </div>
        {kpi.revenue !== null && (<>
        <div className="kpi-card" style={{ '--kpi-color': 'var(--success)' } as React.CSSProperties}>
          <div className="kpi-icon" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
            <span style={{ fontSize: '20px' }}>💰</span>
          </div>
          <div className="kpi-info">
            <div className="kpi-label">{t('Pendapatan Bulan Ini')}</div>
            <div className="kpi-value" style={{ fontSize: '22px' }}>{money(kpi.revenue ?? 0)}</div>
            <div className="kpi-change up">● {t('{n} tagihan lunas', { n: kpi.paidInvoices })}</div>
          </div>
        </div>
        <div className="kpi-card" style={{ '--kpi-color': 'var(--danger)' } as React.CSSProperties}>
          <div className="kpi-icon" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
            <span style={{ fontSize: '20px' }}>⚠️</span>
          </div>
          <div className="kpi-info">
            <div className="kpi-label">{t('Tunggakan')}</div>
            <div className="kpi-value" style={{ fontSize: '22px' }}>{money(kpi.tunggakan ?? 0)}</div>
            <div className="kpi-change down">● {t('{n} belum bayar', { n: kpi.unpaidInvoices })}</div>
          </div>
        </div>
        </>)}
        {seesNetwork && (
        <div className="kpi-card" style={{ '--kpi-color': 'var(--info)' } as React.CSSProperties}>
          <div className="kpi-icon" style={{ background: 'var(--info-bg)', color: 'var(--info)' }}>
            <span style={{ fontSize: '20px' }}>🔧</span>
          </div>
          <div className="kpi-info">
            <div className="kpi-label">{t('Router Online')}</div>
            <div className="kpi-value">{kpi.onlineRouters}<span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>/{kpi.totalRouters}</span></div>
            {kpi.offlineRouters > 0 && <div className="kpi-change down">● {t('{n} offline', { n: kpi.offlineRouters })}</div>}
          </div>
        </div>
        )}
      </div>

      <HomeMenu />

      {/* Status Cards Row */}
      <div className="grid-3 mb-6">
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '32px', fontWeight: 900, color: 'var(--success)' }}>{kpi.activeCustomers}</div>
          <div className="text-sm text-muted" style={{ marginTop: '4px' }}>{t('Pelanggan Aktif')}</div>
          <div style={{ marginTop: '8px', height: '4px', borderRadius: '2px', background: 'var(--bg-input)' }}>
            <div style={{ height: '100%', borderRadius: '2px', background: 'var(--success)', width: `${share(kpi.activeCustomers)}%` }} />
          </div>
        </div>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '32px', fontWeight: 900, color: 'var(--warning)' }}>{kpi.isolirCustomers}</div>
          <div className="text-sm text-muted" style={{ marginTop: '4px' }}>{t('Pelanggan Isolir')}</div>
          <div style={{ marginTop: '8px', height: '4px', borderRadius: '2px', background: 'var(--bg-input)' }}>
            <div style={{ height: '100%', borderRadius: '2px', background: 'var(--warning)', width: `${share(kpi.isolirCustomers)}%` }} />
          </div>
        </div>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '32px', fontWeight: 900, color: 'var(--danger)' }}>{kpi.nonaktifCustomers}</div>
          <div className="text-sm text-muted" style={{ marginTop: '4px' }}>{t('Nonaktif')}</div>
          <div style={{ marginTop: '8px', height: '4px', borderRadius: '2px', background: 'var(--bg-input)' }}>
            <div style={{ height: '100%', borderRadius: '2px', background: 'var(--danger)', width: `${share(kpi.nonaktifCustomers)}%` }} />
          </div>
        </div>
      </div>

      {/* Bottom Row: Packages + Activity Log */}
      <div className={data.recentLogs ? 'grid-7-3' : ''}>
        <div className="card">
          <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '16px' }}>{t('Distribusi Pelanggan per Paket')}</h3>
          <div className="table-container" style={{ border: 'none' }}>
            <table className="data-table">
              <thead><tr><th>{t('Paket')}</th><th className="text-right">{t('Pelanggan')}</th><th>{t('Distribusi')}</th></tr></thead>
              <tbody>
                {data.customersByPackage.map((p, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.packageName}</td>
                    <td className="text-right">{p.count}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ flex: 1, height: '6px', borderRadius: '3px', background: 'var(--bg-input)' }}>
                          <div style={{ height: '100%', borderRadius: '3px', background: `hsl(${220 + i * 30}, 70%, 55%)`, width: `${share(p.count)}%` }} />
                        </div>
                        <span className="text-sm text-muted">{Math.round(share(p.count))}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {data.recentLogs && <div className="card">
          <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '16px' }}>{t('Aktivitas Terbaru')}</h3>
          {data.recentLogs.map(log => (
            <div className="activity-item" key={log.id}>
              <div className="activity-dot" style={{ background: ACTION_COLORS[log.action] || 'var(--text-muted)' }} />
              <div className="activity-content">
                <div className="action">{log.detail}</div>
                <div className="time">{log.staffName} · {timeAgo(log.createdAt, lang)}</div>
              </div>
            </div>
          ))}
        </div>}
      </div>
    </div>
  );
}
