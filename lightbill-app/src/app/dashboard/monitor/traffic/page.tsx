'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useState, useCallback, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, hasSession } from '@/lib/api';
import BandwidthVisualizer from '@/components/BandwidthVisualizer';
import { useRouter } from 'next/navigation';
import { Users, RefreshCw, } from 'lucide-react';
import { errorMessage } from '@/lib/errors';

interface RouterNode {
  id: string;
  name: string;
  isOnline: boolean;
  version: string;
}

interface TopConsumer {
  id: string;
  customerId: string;
  customerName: string;
  pppoeUser: string;
  packageName: string;
  downloadGiB: number;
  uploadGiB: number;
  totalGiB: number;
}

export default function TrafficMonitorPage() {
  const { t } = useLanguage();
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [routers, setRouters] = useState<RouterNode[]>([]);
  const [selectedRouterId, setSelectedRouterId] = useState<string>('');
  const [selectedInterface, setSelectedInterface] = useState<string>('ether1');
  const [customInterface, setCustomInterface] = useState<string>('');
  const [showCustomInput, setShowCustomInput] = useState(false);
  
  const [topConsumers, setTopConsumers] = useState<TopConsumer[]>([]);
  const [loadingConsumers, setLoadingConsumers] = useState(false);
  const [routersLoading, setRoutersLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Default interfaces for dropdown
  const presetInterfaces = ['ether1', 'ether2', 'ether3', 'ether4', 'bridge', 'wlan1', 'sfp-plus1'];

  // Load available routers
  const loadRouters = useCallback(async () => {
    try {
      const res = await apiFetch('/api/routers');
      if (res.ok) {
        const data = await res.json();
        setRouters(data);
        const onlineRouter = data.find((r: RouterNode) => r.isOnline);
        if (onlineRouter) {
          setSelectedRouterId(onlineRouter.id);
        } else if (data.length > 0) {
          setSelectedRouterId(data[0].id);
        }
      }
    } catch (err) {
      console.error('Gagal mengambil data router:', err);
    } finally {
      setRoutersLoading(false);
    }
  }, []);

  // Load top consumers for selected router
  const consumersOf = useRef(''); // the selected router; answers for another are ignored
  const loadTopConsumers = useCallback(async (routerId: string) => {
    if (!routerId) return;
    consumersOf.current = routerId;
    setLoadingConsumers(true);
    setErrorMsg(null);
    let consumers: TopConsumer[] = [];
    let failure: string | null = null;
    try {
      const res = await apiFetch(`/api/routers/${routerId}/top-consumers`);
      const data = await res.json();
      if (res.ok && data.success) consumers = data.topConsumers || [];
      else failure = data.error || 'Gagal memuat data konsumen teratas.';
    } catch (err) {
      failure = errorMessage(err) || 'Terjadi kesalahan saat memuat data konsumen.';
    }
    if (consumersOf.current !== routerId) return;
    setTopConsumers(consumers);
    setErrorMsg(failure);
    setLoadingConsumers(false);
  }, []);

  const activeInterface = showCustomInput ? customInterface : selectedInterface;
  const selectedRouter = routers.find(r => r.id === selectedRouterId);

  const loadOnMount = useEffectEvent(() => {
    // The session cookie authenticates the request; this only gates rendering.
    if (hasSession()) setToken('session');
  });
  useEffect(() => afterEffect(loadOnMount), []);
  const reloadOnLoadRouters = useEffectEvent(() => {
    loadRouters();
  });
  useEffect(() => afterEffect(reloadOnLoadRouters), [loadRouters]);
  const reloadOnSelectedRouterIdLoadTopConsumers = useEffectEvent(() => {
    if (selectedRouterId) {
      loadTopConsumers(selectedRouterId);
    }
  });
  useEffect(() => afterEffect(reloadOnSelectedRouterIdLoadTopConsumers), [selectedRouterId, loadTopConsumers]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Tab Navigation Toggle */}
      <div style={{ 
        display: 'flex', 
        borderBottom: '1px solid var(--border)', 
        gap: '24px',
        paddingBottom: '0px'
      }}>
        <button 
          onClick={() => router.push('/dashboard/monitor')}
          style={{
            padding: '12px 4px',
            background: 'none',
            border: 'none',
            borderBottom: '2px solid transparent',
            color: 'var(--text-muted)',
            fontWeight: 600,
            cursor: 'pointer',
            fontSize: '15px',
            transition: 'all 0.2s'
          }}
        >
          {t('📡 Sesi PPPoE Aktif')}
        </button>
        <button 
          style={{
            padding: '12px 4px',
            background: 'none',
            border: 'none',
            borderBottom: '2px solid var(--primary)',
            color: 'var(--primary)',
            fontWeight: 700,
            cursor: 'default',
            fontSize: '15px'
          }}
        >
          {t('📈 Trafik Real-time & Top Konsumen')}
        </button>
      </div>

      {/* Header and Router Selection toolbar */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Trafik Interface & Top Konsumen')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>{t('Pantau beban bandwidth interface router dan ranking total pemakaian kuota pelanggan bulan ini.')}</p>
        </div>
        
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          {routersLoading ? (
            <span className="text-sm text-muted">{t('Memuat daftar router...')}</span>
          ) : routers.length === 0 ? (
            <span className="text-sm text-danger">{t('Belum ada router terdaftar')}</span>
          ) : (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className="text-sm text-muted">{t('Router:')}</span>
              <select
                className="form-select"
                style={{ minWidth: '180px', padding: '8px 12px' }}
                value={selectedRouterId}
                onChange={e => setSelectedRouterId(e.target.value)}
              >
                {routers.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.isOnline ? t('🟢 Online') : t('🔴 Offline')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span className="text-sm text-muted">{t('Interface:')}</span>
            {!showCustomInput ? (
              <select
                className="form-select"
                style={{ minWidth: '130px', padding: '8px 12px' }}
                value={selectedInterface}
                onChange={e => {
                  if (e.target.value === 'custom') {
                    setShowCustomInput(true);
                  } else {
                    setSelectedInterface(e.target.value);
                  }
                }}
              >
                {presetInterfaces.map(i => (
                  <option key={i} value={i}>{i}</option>
                ))}
                <option value="custom">{t('✏️ Kustom...')}</option>
              </select>
            ) : (
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ width: '110px', padding: '8px 12px' }}
                  placeholder={t('Nama interface')}
                  value={customInterface}
                  onChange={e => setCustomInterface(e.target.value)}
                />
                <button 
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '8px' }}
                  onClick={() => {
                    setShowCustomInput(false);
                    setSelectedInterface('ether1');
                  }}
                  title={t('Kembali ke Pilihan')}
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          <button
            className="btn btn-ghost"
            onClick={() => selectedRouterId && loadTopConsumers(selectedRouterId)}
            disabled={loadingConsumers || !selectedRouterId}
            style={{ padding: '8px 12px', fontSize: '14px' }}
          >
            <RefreshCw size={14} className={loadingConsumers ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Main Grid Layout */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: '1fr',
        gap: '24px'
      }}>
        
        {/* Real-time Traffic Graph Section */}
        {selectedRouterId && activeInterface && (
          <div>
            <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              <span className="badge badge-info" style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{t('Router: {name}', { name: selectedRouter?.name ?? '' })}
              </span>
              <span className="badge badge-primary" style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{t('Interface: {activeInterface}', { activeInterface })}
              </span>
            </div>
            {token && (
              <BandwidthVisualizer 
                key={`${selectedRouterId}:${activeInterface}`} 
                token={token} 
                apiUrl={`/api/routers/${selectedRouterId}/traffic?interface=${activeInterface}`} 
              />
            )}
          </div>
        )}

        {/* Top consumers block */}
        <div className="card" style={{ padding: '0px', overflow: 'hidden' }}>
          <div style={{ 
            padding: '20px', 
            borderBottom: '1px solid var(--border)', 
            display: 'flex', 
            justifyContent: 'space-between', 
            alignItems: 'center' 
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Users size={20} className="text-primary" />
              <span style={{ fontWeight: 800, color: 'var(--foreground)', fontSize: '16px' }}>
                {t('Konsumen Bandwidth Teratas Bulan Ini')}
              </span>
            </div>
            <span className="badge badge-info" style={{ borderRadius: '20px', fontWeight: 600 }}>
              {t('Top 10 Penggunaan Terbanyak')}
            </span>
          </div>

          {errorMsg && (
            <div style={{ margin: '20px', padding: '14px', borderRadius: 'var(--radius-md)', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
              ⚠️ {t(errorMsg)}
            </div>
          )}

          {loadingConsumers ? (
            <div className="text-center text-muted" style={{ padding: '60px' }}>
              <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 12px auto', display: 'block' }} />
              {t('Memuat data akumulasi pemakaian kuota...')}
            </div>
          ) : topConsumers.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '60px' }}>
              {t('📭 Belum ada rekaman pemakaian data (GiB) untuk pelanggan di router ini pada bulan ini.')}
              <p className="text-xs text-muted mt-1">{t('Pastikan cron job bandwidth monitor berjalan untuk mengakumulasi pemakaian.')}</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Peringkat')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Nama Pelanggan')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Username PPPoE')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Paket')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)', textAlign: 'right' }}>{t('Download (In)')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)', textAlign: 'right' }}>{t('Upload (Out)')}</th>
                    <th style={{ padding: '16px 20px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--text-muted)', textAlign: 'right' }}>{t('Total Kuota')}</th>
                  </tr>
                </thead>
                <tbody>
                  {topConsumers.map((c, index) => {
                    const colors = ['#f59e0b', '#10b981', '#3b82f6'];
                    const badgeBg = index < 3 ? colors[index] : 'transparent';
                    const textColor = index < 3 ? '#ffffff' : 'var(--foreground)';
                    return (
                      <tr key={c.id} style={{ borderBottom: '1px solid var(--border)' }} className="hover-trigger">
                        <td style={{ padding: '16px 20px' }}>
                          <span style={{ 
                            display: 'inline-flex', 
                            alignItems: 'center', 
                            justifyContent: 'center',
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            backgroundColor: badgeBg,
                            color: textColor,
                            fontWeight: 'bold',
                            fontSize: '13px'
                          }}>
                            {index + 1}
                          </span>
                        </td>
                        <td style={{ padding: '16px 20px' }}>
                          <strong style={{ color: 'var(--foreground)' }}>{c.customerName}</strong>
                        </td>
                        <td style={{ padding: '16px 20px', fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--text-muted)' }}>
                          {c.pppoeUser}
                        </td>
                        <td style={{ padding: '16px 20px' }}>
                          <span className="badge badge-info">{c.packageName}</span>
                        </td>
                        <td style={{ padding: '16px 20px', textAlign: 'right', fontWeight: 500, color: 'var(--text-muted)' }}>
                          {t('{downloadGiB} GiB', { downloadGiB: c.downloadGiB })}</td>
                        <td style={{ padding: '16px 20px', textAlign: 'right', fontWeight: 500, color: 'var(--text-muted)' }}>
                          {t('{uploadGiB} GiB', { uploadGiB: c.uploadGiB })}</td>
                        <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                          <strong style={{ 
                            color: index === 0 ? 'var(--warning)' : 'var(--primary)',
                            fontSize: '14px' 
                          }}>
                            {t('{totalGiB} GiB', { totalGiB: c.totalGiB })}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
