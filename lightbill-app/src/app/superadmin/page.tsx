'use client';
import { useEffect, useState } from 'react';
import { apiFetch, formatRupiah, formatDateTime } from '@/lib/api';
import { useRouter } from 'next/navigation';

export default function SuperAdminDashboard() {
  const router = useRouter();
  const [stats, setStats] = useState<any>(null);
  const [recentTenants, setRecentTenants] = useState<any[]>([]);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadData() {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;

        const res = await apiFetch('/api/platform/analytics');
        if (!res.ok) {
          throw new Error('Gagal mengambil data analitik platform.');
        }
        const data = await res.json();
        if (data.success) {
          setStats(data.stats);
          setRecentTenants(data.recentTenants || []);
          setRecentPayments(data.recentPayments || []);
        }
      } catch (err: any) {
        console.error(err);
        setError(err.message || 'Terjadi kesalahan saat memuat dashboard.');
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', minHeight: '400px', alignItems: 'center', justifyContent: 'center' }}>
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error mb-20">
        <span>⚠️</span>
        <div>{error}</div>
      </div>
    );
  }

  return (
    <div className="space-y-24 animate-in">
      {/* Overview stats */}
      <div className="kpi-grid">
        <div className="kpi-card" style={{ '--kpi-color': 'var(--primary)' } as any}>
          <div className="kpi-icon icon-box-primary">🏢</div>
          <div className="kpi-info">
            <div className="kpi-label">Total ISP (Tenant)</div>
            <div className="kpi-value">{stats?.totalTenants || 0}</div>
            <div className="kpi-change up">
              <span>🟢</span> {stats?.activeTenants || 0} Aktif
            </div>
          </div>
        </div>

        <div className="kpi-card" style={{ '--kpi-color': 'var(--clr-success)' } as any}>
          <div className="kpi-icon icon-box-success">💵</div>
          <div className="kpi-info">
            <div className="kpi-label">Estimasi MRR</div>
            <div className="kpi-value">{formatRupiah(stats?.mrr || 0)}</div>
            <div className="kpi-change text-success">Monthly Recurring Revenue</div>
          </div>
        </div>

        <div className="kpi-card" style={{ '--kpi-color': 'var(--clr-purple)' } as any}>
          <div className="kpi-icon icon-box-purple">💎</div>
          <div className="kpi-info">
            <div className="kpi-label">Subskripsi Aktif</div>
            <div className="kpi-value">{stats?.activeSubscriptions || 0}</div>
            <div className="kpi-change text-muted">Paket berbayar (Starter/Pro)</div>
          </div>
        </div>

        <div className="kpi-card" style={{ '--kpi-color': 'var(--clr-warning)' } as any}>
          <div className="kpi-icon icon-box-warning">⚡</div>
          <div className="kpi-info">
            <div className="kpi-label">Active Trials</div>
            <div className="kpi-value">{stats?.activeTrials || 0}</div>
            <div className="kpi-change text-warning">Sedang uji coba gratis</div>
          </div>
        </div>
      </div>

      {/* Platform usage stats */}
      <div className="card">
        <div className="card-header" style={{ background: 'transparent', padding: '0 0 16px 0', borderBottom: '1px solid var(--border-color)' }}>
          <h3>🚀 Akumulasi Resource Platform</h3>
        </div>
        <div className="card-body" style={{ padding: '20px 0 0 0' }}>
          <div className="grid grid-cols-3 gap-16 text-center">
            <div style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--primary)' }}>{stats?.totalCustomers || 0}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Total Pelanggan ISP</div>
            </div>
            <div style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--success)' }}>{stats?.totalStaff || 0}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Total Karyawan ISP</div>
            </div>
            <div style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--purple)' }}>{stats?.totalRouters || 0}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Total Router MikroTik</div>
            </div>
          </div>
        </div>
      </div>

      {/* Two columns layout */}
      <div className="grid-2">
        {/* Recent Registrations */}
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', padding: '0 0 16px 0' }}>
            <h3 style={{ fontSize: '15px' }}>🏢 Pendaftaran ISP Baru</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => router.push('/superadmin/tenants')}>
              Lihat Semua
            </button>
          </div>
          <div className="card-body" style={{ padding: '16px 0 0 0' }}>
            {recentTenants.length === 0 ? (
              <p className="text-center text-muted py-12">Belum ada tenant terdaftar.</p>
            ) : (
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nama ISP</th>
                      <th>Paket</th>
                      <th>Status</th>
                      <th>Tanggal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentTenants.map(t => (
                      <tr key={t.id}>
                        <td className="font-semibold">{t.name}</td>
                        <td>
                          <span className={`badge ${t.plan === 'trial' ? 'badge-draft' : 'badge-terbit'}`}>
                            {t.plan.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${t.isActive ? 'badge-active' : 'badge-nonaktif'}`}>
                            {t.isActive ? 'Aktif' : 'Suspend'}
                          </span>
                        </td>
                        <td style={{ fontSize: '11px' }}>{new Date(t.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Recent Payments */}
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', padding: '0 0 16px 0' }}>
            <h3 style={{ fontSize: '15px' }}>💳 Pembayaran Terakhir</h3>
            <span className="badge badge-online">Live</span>
          </div>
          <div className="card-body" style={{ padding: '16px 0 0 0' }}>
            {recentPayments.length === 0 ? (
              <p className="text-center text-muted py-12">Belum ada transaksi terekam.</p>
            ) : (
              <div className="space-y-12">
                {recentPayments.map(p => (
                  <div key={p.id} className="flex justify-between items-center p-12" style={{ background: 'rgba(255,255,255,0.01)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600 }}>{p.tenantName}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        Periode: {p.period} • {p.method?.toUpperCase() || 'MANUAL'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--success)' }}>
                        +{formatRupiah(p.amount)}
                      </div>
                      <span className="badge badge-active btn-sm" style={{ fontSize: '9px', padding: '1px 6px' }}>LUNAS</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
