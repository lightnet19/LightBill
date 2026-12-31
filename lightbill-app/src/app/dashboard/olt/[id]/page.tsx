'use client';
import { useLanguage } from '@/components/LanguageProvider';
import Link from 'next/link';
import { useEffect, useRef, useState, useCallback, use, useEffectEvent } from 'react';
import { useIsClient } from '@/lib/use-is-client';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, clockTime, formatDateTime } from '@/lib/api';
import RegisterModal from './register-modal';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, Legend } from 'recharts';
import { errorMessage } from '@/lib/errors';

interface OltDetails {
  id: string;
  name: string;
  vendor: string;
  model: string | null;
  host: string;
  port: number;
  protocol: string;
  accessMode: string;
}

interface OntDevice {
  id: string;
  oltId: string;
  customerId: string | null;
  sn: string | null;
  ponPort: string;
  onuId: number | null;
  onuType: string | null;
  vlan: number | null;
  rxPower: number | null;
  txPower: number | null;
  status: string;
  lastPolled: string | null;
  customer?: {
    id: string;
    name: string;
    pppoeUser: string | null;
  } | null;
}

interface UnconfiguredOnt {
  sn: string;
  ponPort: string;
}

interface OltSystemInfo {
  hostname?: string;
  version?: string;
  uptime?: string;
  cpuUsage?: number;
  memUsage?: number;
  temperature?: number;
}

interface ZtpProfile {
  id: string;
  ponPort: string;
  isEnabled: boolean;
  routerId: string;
  packageId: string;
  vlanId: number;
  lineProfile: string;
  srvProfile: string;
  omciMode: 'router' | 'bridge';
  enableHotspot: boolean;
  hotspotVlanId: number | null;
  hotspotSsid: string | null;
  profileName?: string;
  name?: string;
  router?: { name: string } | null;
  package?: { name: string } | null;
}

interface NamedRef { id: string; name: string }

export default function OltDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { lang, t } = useLanguage();
  const { id: oltId } = use(params);

  const [olt, setOlt] = useState<OltDetails | null>(null);
  const [onts, setOnts] = useState<OntDevice[]>([]);
  const [uncfgOnts, setUncfgOnts] = useState<UnconfiguredOnt[]>([]);
  
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'registered' | 'discovery' | 'system' | 'history' | 'ztp'>('registered');
  
  // States for discovery
  const [loadingDiscovery, setLoadingDiscovery] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  // States for system info
  const [systemInfo, setSystemInfo] = useState<OltSystemInfo | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [systemError, setSystemError] = useState<string | null>(null);

  // States for registration modal
  const [showRegModal, setShowRegModal] = useState(false);
  const [regSn, setRegSn] = useState('');
  const [regPon, setRegPon] = useState('');

  // States for inline action indicators
  const [pollingId, setPollingId] = useState<string | null>(null);
  const [rebootingId, setRebootingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // History states
  // true only in the browser (portals need document.body)
  const mounted = useIsClient();
  const [selectedOntId, setSelectedOntId] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<{
    history: Array<{ rxPower: number | null; txPower: number | null; status: string; recordedAt: string }>;
    thresholds: { warn: number; crit: number };
  } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // ZTP profiles state
  const [ztpProfiles, setZtpProfiles] = useState<ZtpProfile[]>([]);
  const [routers, setRouters] = useState<NamedRef[]>([]);
  const [packages, setPackages] = useState<(NamedRef & { profileName?: string })[]>([]);
  const [loadingZtp, setLoadingZtp] = useState(false);
  const [ztpError, setZtpError] = useState<string | null>(null);

  // ZTP Form states
  const [showZtpForm, setShowZtpForm] = useState(false);
  const [editingZtpId, setEditingZtpId] = useState<string | null>(null);
  const [ztpPonPort, setZtpPonPort] = useState('ALL');
  const [ztpRouterId, setZtpRouterId] = useState('');
  const [ztpPackageId, setZtpPackageId] = useState('');
  const [ztpVlanId, setZtpVlanId] = useState(100);
  const [ztpLineProfile, setZtpLineProfile] = useState('ZTP-LINE');
  const [ztpSrvProfile, setZtpSrvProfile] = useState('ZTP-SRV');
  const [ztpOmciMode, setZtpOmciMode] = useState<'router' | 'bridge'>('router');
  const [ztpEnableHotspot, setZtpEnableHotspot] = useState(false);
  const [ztpHotspotVlanId, setZtpHotspotVlanId] = useState('');
  const [ztpHotspotSsid, setZtpHotspotSsid] = useState('');
  const [ztpIsEnabled, setZtpIsEnabled] = useState(true);

  const loadZtpData = async () => {
    setLoadingZtp(true);
    setZtpError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ztp`);
      const data = await res.json();
      if (res.ok && data.success) {
        setZtpProfiles(data.profiles);
        setRouters(data.routers);
        setPackages(data.packages);
        
        // Prefill default router and package if list has items and none is selected
        if (data.routers.length > 0 && !ztpRouterId) {
          setZtpRouterId(data.routers[0].id);
        }
        if (data.packages.length > 0 && !ztpPackageId) {
          setZtpPackageId(data.packages[0].id);
        }
      } else {
        setZtpError(t(data.error || 'Gagal memuat konfigurasi ZTP.'));
      }
    } catch (err) {
      setZtpError(errorMessage(err) || t('Koneksi error.'));
    } finally {
      setLoadingZtp(false);
    }
  };

  const handleSaveZtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingZtp(true);
    setZtpError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ztp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingZtpId,
          ponPort: ztpPonPort,
          routerId: ztpRouterId,
          packageId: ztpPackageId,
          vlanId: ztpVlanId,
          lineProfile: ztpLineProfile,
          srvProfile: ztpSrvProfile,
          omciMode: ztpOmciMode,
          enableHotspot: ztpEnableHotspot,
          hotspotVlanId: ztpEnableHotspot ? parseInt(ztpHotspotVlanId) : null,
          hotspotSsid: ztpEnableHotspot ? ztpHotspotSsid : null,
          isEnabled: ztpIsEnabled,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setShowZtpForm(false);
        setEditingZtpId(null);
        loadZtpData();
      } else {
        setZtpError(t(data.error || 'Gagal menyimpan profil ZTP.'));
      }
    } catch (err) {
      setZtpError(errorMessage(err) || t('Koneksi error.'));
    } finally {
      setLoadingZtp(false);
    }
  };

  const handleDeleteZtp = async (profileId: string) => {
    if (!confirm(t('Apakah Anda yakin ingin menghapus profil ZTP ini? Auto-ZTP untuk port PON ini akan dinonaktifkan.'))) return;
    setLoadingZtp(true);
    setZtpError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ztp?profileId=${profileId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        loadZtpData();
      } else {
        setZtpError(t(data.error || 'Gagal menghapus profil ZTP.'));
      }
    } catch (err) {
      setZtpError(errorMessage(err) || t('Koneksi error.'));
    } finally {
      setLoadingZtp(false);
    }
  };

  const loadOltAndOnts = useCallback(async () => {
    try {
      const oRes = await apiFetch(`/api/olt/${oltId}`);
      if (oRes.ok) {
        setOlt(await oRes.json());
      }

      const ontRes = await apiFetch(`/api/olt/${oltId}/ont`);
      if (ontRes.ok) {
        setOnts(await ontRes.json());
      }
    } catch (err) {
      console.error('Failed to load OLT details:', err);
    } finally {
      setLoading(false);
    }
  }, [oltId]);

  useEffect(() => afterEffect(loadOltAndOnts), [loadOltAndOnts]);

  // The ONT whose graph is wanted; an answer for another one is ignored.
  const historyOf = useRef<string | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const loadHistory = useCallback(async (ontId: string) => {
    setLoadingHistory(true);
    setHistoryData(null);
    let data = null;
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ont/${ontId}/history`);
      if (res.ok) data = await res.json();
    } catch (err) {
      console.error('Failed to load ONT history:', err);
    }
    if (historyOf.current !== ontId) return;
    setHistoryData(data);
    setHistoryFailed(!data);
    setLoadingHistory(false);
  }, [oltId]);

  useEffect(() => afterEffect(() => {
    historyOf.current = selectedOntId;
    if (selectedOntId) loadHistory(selectedOntId);
    else setHistoryData(null);
  }), [selectedOntId, loadHistory]);

  const loadDiscovery = async () => {
    setLoadingDiscovery(true);
    setDiscoveryError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/discovery`);
      const data = await res.json();
      if (res.ok) {
        setUncfgOnts(data);
      } else {
        setDiscoveryError(t(data.error || 'Gagal memuat unconfigured ONT.'));
      }
    } catch (err) {
      setDiscoveryError(errorMessage(err) || t('Koneksi error.'));
    } finally {
      setLoadingDiscovery(false);
    }
  };

  const loadSystemInfo = async () => {
    setLoadingSystem(true);
    setSystemError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/test`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setSystemInfo(data.systemInfo);
      } else {
        setSystemError(t(data.error || 'Gagal memuat informasi system hardware OLT.'));
      }
    } catch (err) {
      setSystemError(errorMessage(err) || t('Koneksi error.'));
    } finally {
      setLoadingSystem(false);
    }
  };

  const loadTab = useEffectEvent((tab: string) => {
    if (tab === 'discovery') loadDiscovery();
    else if (tab === 'system') loadSystemInfo();
    else if (tab === 'ztp') loadZtpData();
  });
  useEffect(() => afterEffect(() => loadTab(activeTab)), [activeTab]);

  const pollOntStatus = async (ontId: string) => {
    setPollingId(ontId);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ont/${ontId}`);
      const updated = await res.json();
      if (res.ok) {
        // With an error these are the last known values, not a live reading.
        const { error, ...ont } = updated;
        setOnts(prev => prev.map(o => o.id === ontId ? ont : o));
        if (error) alert(t("{error}\n\nYang tampil adalah data terakhir yang tersimpan.", { error }));
      } else {
        alert(t(updated.error || 'Gagal merefresh status ONT.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setPollingId(null);
    }
  };

  const rebootOnt = async (ontId: string, sn: string) => {
    if (!confirm(t('Apakah Anda yakin ingin me-reboot ONT dengan Serial Number {sn}? Sinyal reboot akan dikirimkan langsung.', { sn }))) return;
    setRebootingId(ontId);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ont/${ontId}/reboot`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        alert(t('Perintah reboot berhasil dikirim!'));
        pollOntStatus(ontId);
      } else {
        alert(t(data.error || 'Gagal me-reboot ONT.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setRebootingId(null);
    }
  };

  const deleteOnt = async (ontId: string, sn: string) => {
    if (!confirm(t('Hapus registrasi ONT {sn} dari OLT fisik dan database? Tindakan ini akan memutus koneksi internet pelanggan.', { sn }))) return;
    setDeletingId(ontId);
    try {
      const url = `/api/olt/${oltId}/ont/${ontId}`;
      let res = await apiFetch(url, { method: 'DELETE' });
      let data = res.ok ? null : await res.json();
      if (data?.canRemoveRecord) {
        if (!confirm(t("{error}\n\nHapus dari database saja? Pilih ini hanya bila OLT sudah tidak dipakai atau ONT ini sudah tidak ada di OLT. Bila masih terdaftar di OLT, ONT tetap menyala.", { error: t(data.error || '') }))) return;
        res = await apiFetch(`${url}?recordOnly=1`, { method: 'DELETE' });
        data = res.ok ? null : await res.json();
      }
      if (res.ok) setOnts(prev => prev.filter(o => o.id !== ontId));
      else alert(t(data?.error || 'Gagal menghapus registrasi ONT.'));
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setDeletingId(null);
    }
  };

  const triggerRegister = (sn: string, ponPort: string) => {
    setRegSn(sn);
    setRegPon(ponPort);
    setShowRegModal(true);
  };

  const handleRegSuccess = () => {
    setShowRegModal(false);
    setActiveTab('registered');
    loadOltAndOnts();
  };

  const getRxPowerColor = (rx: number | null) => {
    if (rx === null) return 'var(--text-muted)';
    if (rx >= -25 && rx <= -15) return 'var(--success)';
    if (rx > -28 && rx < -25) return 'var(--warning)';
    return 'var(--danger)';
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status.toLowerCase()) {
      case 'online': return 'badge-online';
      case 'offline': return 'badge-offline';
      case 'los':
      default: return 'badge-offline'; // using offline style with red dot
    }
  };

  if (loading) {
    return <div className="text-center text-muted" style={{ padding: '100px' }}>{t('Memuat detail OLT dan ONT terdaftar...')}</div>;
  }

  if (!olt) {
    return (
      <div className="card text-center text-muted" style={{ padding: '60px' }}>
        <h3>{t('OLT Tidak Ditemukan')}</h3>
        <p className="text-sm">{t('Perangkat OLT yang dicari tidak tersedia atau Anda tidak memiliki akses.')}</p>
        <Link href="/dashboard/olt" className="btn btn-primary btn-sm" style={{ margin: '12px auto 0 auto' }}>{t('Kembali ke Daftar')}</Link>
      </div>
    );
  }

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Info */}
      <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Link href="/dashboard/olt" style={{ textDecoration: 'none', fontSize: '18px', marginRight: '6px' }}>⬅️</Link>
              <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800 }}>{olt.name}</h2>
            </div>
            <p className="text-sm text-muted" style={{ margin: '6px 0 0 0' }}>
              {t('Vendor:')}{' '}<strong style={{ textTransform: 'uppercase' }}>{olt.vendor}</strong>{' '}{t('| Host:')}{' '}<strong>{olt.host}:{olt.port}</strong>{' '}{t('| Protokol:')}{' '}<strong>{olt.protocol.toUpperCase()}</strong>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => activeTab === 'discovery' ? loadDiscovery() : activeTab === 'system' ? loadSystemInfo() : loadOltAndOnts()}>
              {t('🔄 Refresh Halaman')}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '4px' }}>
        <button
          className={`btn btn-sm ${activeTab === 'registered' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
          onClick={() => setActiveTab('registered')}
        >{t('👥 ONT Terdaftar ({n})', { n: onts.length })}</button>
        <button
          className={`btn btn-sm ${activeTab === 'discovery' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
          onClick={() => setActiveTab('discovery')}
        >{t('⚡ Discovery ONT Baru {length}', { length: uncfgOnts.length > 0 ? `(${uncfgOnts.length})` : '' })}
        </button>
        <button
          className={`btn btn-sm ${activeTab === 'system' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
          onClick={() => setActiveTab('system')}
        >
          {t('📊 Status Hardware')}
        </button>
        <button
          className={`btn btn-sm ${activeTab === 'history' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
          onClick={() => setActiveTab('history')}
        >
          {t('📈 Histori Sinyal')}
        </button>
        <button
          className={`btn btn-sm ${activeTab === 'ztp' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
          onClick={() => setActiveTab('ztp')}
        >
          {t('⚙️ Auto ZTP Profiles')}
        </button>
      </div>

      {/* Tab Contents */}
      {activeTab === 'registered' && (
        <div className="card" style={{ padding: '0px', overflow: 'hidden' }}>
          {onts.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '60px' }}>
              <div style={{ fontSize: '32px', marginBottom: '12px' }}>📡</div>
              <div style={{ fontWeight: 700 }}>{t('Belum Ada ONT Terdaftar')}</div>
              <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>{t('Registrasikan ONT baru dari tab "Discovery ONT Baru" untuk menghubungkan pelanggan.')}</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.01)' }}>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Pelanggan & PPPoE')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Serial Number')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('PON Port & ONU ID')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Tipe')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Status Koneksi')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Rx Power')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px' }}>{t('Last Check')}</th>
                    <th style={{ padding: '14px 16px', fontSize: '13px', textAlign: 'right' }}>{t('Aksi')}</th>
                  </tr>
                </thead>
                <tbody>
                  {onts.map(o => (
                    <tr key={o.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.2s' }}>
                      <td style={{ padding: '14px 16px' }}>
                        {o.customer ? (
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '14px' }}>{o.customer.name}</div>
                            <div className="text-xs text-muted" style={{ fontFamily: 'var(--font-mono)' }}>{o.customer.pppoeUser || t('Hotspot')}</div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '13px' }}>{t('Tanpa pelanggan')}</span>
                        )}
                      </td>
                      <td style={{ padding: '14px 16px', fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600 }}>
                        {o.sn}
                      </td>
                      <td style={{ padding: '14px 16px', fontSize: '13px' }}>
                        <div>{t('Port {ponPort}', { ponPort: o.ponPort })}</div>
                        <div className="text-xs text-muted">{t('ONU ID: {onuId}', { onuId: o.onuId ?? '-' })}</div>
                      </td>
                      <td style={{ padding: '14px 16px', fontSize: '13px' }}>
                        {o.onuType}
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span className={`badge ${getStatusBadgeClass(o.status)}`}>
                          <span className="badge-dot" style={{ backgroundColor: o.status.toLowerCase() === 'los' ? '#ef4444' : undefined }} />
                          {t(o.status).toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', fontWeight: 800, color: getRxPowerColor(o.rxPower) }}>
                        {o.rxPower !== null ? t('{rxPower} dBm', { rxPower: o.rxPower }) : '-'}
                      </td>
                      <td style={{ padding: '14px 16px', fontSize: '11px', color: 'var(--text-muted)' }}>
                        {o.lastPolled ? clockTime(o.lastPolled, lang) : '-'}
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => pollOntStatus(o.id)}
                            disabled={pollingId === o.id}
                            title={t('Refresh optical power status')}
                          >
                            {pollingId === o.id ? t('Refres...') : t('🔄 Live Check')}
                          </button>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => rebootOnt(o.id, o.sn || '')}
                            disabled={rebootingId === o.id}
                            title={t('Reboot ONT')}
                          >
                            {rebootingId === o.id ? t('Rebooting...') : t('🔌 Reboot')}
                          </button>
                          <button
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => deleteOnt(o.id, o.sn || '')}
                            disabled={deletingId === o.id}
                            title={t('Hapus Registrasi')}
                            style={{ color: 'var(--danger)' }}
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'discovery' && (
        <div className="card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t('ONT Belum Teregistrasi (Discovered)')}</h3>
            <button className="btn btn-ghost btn-sm" onClick={loadDiscovery} disabled={loadingDiscovery}>
              {loadingDiscovery ? t('Mencari...') : t('🔄 Pindai Ulang')}
            </button>
          </div>

          {loadingDiscovery ? (
            <div className="text-center text-muted" style={{ padding: '60px' }}>{t('Mendeteksi unconfigured ONT dari port fisik OLT...')}</div>
          ) : discoveryError ? (
            <div style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.15)',
              color: 'var(--danger)',
              fontSize: '13px'
            }}>
              ⚠️ {t(discoveryError)}
            </div>
          ) : uncfgOnts.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '40px' }}>
              <div style={{ fontSize: '28px', marginBottom: '8px' }}>🎉</div>
              <div style={{ fontWeight: 700 }}>{t('Tidak Ada ONT Baru Terdeteksi')}</div>
              <p className="text-xs">{t('Seluruh ONT yang terhubung secara fisik telah diregistrasikan.')}</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto', marginTop: '12px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.01)' }}>
                    <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Serial Number (SN)')}</th>
                    <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Discovered Port')}</th>
                    <th style={{ padding: '12px 14px', fontSize: '13px', textAlign: 'right' }}>{t('Aksi')}</th>
                  </tr>
                </thead>
                <tbody>
                  {uncfgOnts.map(u => (
                    <tr key={u.sn} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '12px 14px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                        {u.sn}
                      </td>
                      <td style={{ padding: '12px 14px' }}>{t('PON Port {ponPort}', { ponPort: u.ponPort })}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                        <button className="btn btn-primary btn-sm" onClick={() => triggerRegister(u.sn, u.ponPort)}>
                          {t('⚡ Register ONT')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'system' && (
        <div className="card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t('Status Hardware & Informasi System OLT')}</h3>
            <button className="btn btn-ghost btn-sm" onClick={loadSystemInfo} disabled={loadingSystem}>
              {loadingSystem ? t('Memperbarui...') : t('🔄 Live Poll')}
            </button>
          </div>

          {loadingSystem ? (
            <div className="text-center text-muted" style={{ padding: '60px' }}>{t('Menghubungi OLT untuk mengambil data hardware live...')}</div>
          ) : systemError ? (
            <div style={{
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.15)',
              color: 'var(--danger)',
              fontSize: '13px'
            }}>
              ⚠️ {t(systemError)}
            </div>
          ) : systemInfo ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }} className="animate-in">
              <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'rgba(255,255,255,0.02)' }}>
                <h4 style={{ margin: 0, color: 'var(--primary)', fontSize: '14px' }}>{t('Informasi Sistem')}</h4>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-muted text-sm">{t('Hostname:')}</span>
                  <strong className="text-sm">{systemInfo.hostname}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-muted text-sm">{t('Versi Software:')}</span>
                  <strong className="text-sm">{systemInfo.version}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-muted text-sm">{t('Uptime:')}</span>
                  <strong className="text-sm" style={{ textAlign: 'right' }}>{systemInfo.uptime || '-'}</strong>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', background: 'rgba(255,255,255,0.02)' }}>
                <h4 style={{ margin: 0, color: 'var(--primary)', fontSize: '14px' }}>{t('Utilisasi Hardware')}</h4>
                {systemInfo.cpuUsage !== undefined && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span className="text-muted text-sm">{t('Beban CPU:')}</span>
                      <strong className="text-sm">{systemInfo.cpuUsage}%</strong>
                    </div>
                    <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${systemInfo.cpuUsage}%`, background: 'var(--primary)', borderRadius: '3px' }} />
                    </div>
                  </div>
                )}
                {systemInfo.memUsage !== undefined && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span className="text-muted text-sm">{t('Memori (RAM):')}</span>
                      <strong className="text-sm">{systemInfo.memUsage}%</strong>
                    </div>
                    <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${systemInfo.memUsage}%`, background: 'var(--success)', borderRadius: '3px' }} />
                    </div>
                  </div>
                )}
                {systemInfo.temperature !== undefined && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                    <span className="text-muted text-sm">{t('Suhu Chassis:')}</span>
                    <strong className="text-sm" style={{ color: systemInfo.temperature > 55 ? 'var(--danger)' : 'var(--success)' }}>
                      {systemInfo.temperature} °C
                    </strong>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center text-muted">{t('Klik "Live Poll" untuk melihat status hardware live OLT.')}</div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="card animate-in" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>{t('📈 Tren Histori Sinyal (Rx Power)')}</h3>
            <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
              {t('Lihat grafik perubahan redaman (Rx Power) ONT dari waktu ke waktu untuk mendeteksi degradasi kualitas kabel FO.')}
            </p>
          </div>

          <div className="form-group" style={{ maxWidth: '450px' }}>
            <label className="form-label" style={{ fontWeight: 600, fontSize: '13px', display: 'block', marginBottom: '8px' }}>
              {t('Pilih Perangkat ONT')}
            </label>
            <select
              className="form-select"
              value={selectedOntId || ''}
              onChange={(e) => setSelectedOntId(e.target.value || null)}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                backgroundColor: 'rgba(255,255,255,0.02)',
                color: 'var(--foreground)'
              }}
            >
              <option value="">{t('-- Pilih ONT --')}</option>
              {onts.map(o => (
                <option key={o.id} value={o.id}>
                  {t('{Pelanggan} ({sn}) - Port {ponPort}:{onuId}', { Pelanggan: o.customer?.name || t('Tanpa Pelanggan'), sn: o.sn ?? '-', ponPort: o.ponPort ?? '-', onuId: o.onuId || '-' })}
                </option>
              ))}
            </select>
          </div>

          {!selectedOntId ? (
            <div className="text-center text-muted" style={{ padding: '40px 20px', background: 'rgba(255,255,255,0.01)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border)' }}>
              {t('Silakan pilih salah satu ONT di atas untuk memuat data grafik histori sinyal.')}
            </div>
          ) : loadingHistory ? (
            <div className="text-center text-muted" style={{ padding: '40px 20px' }}>
              {t('Memuat histori sinyal dari database...')}
            </div>
          ) : historyFailed ? (
            <div className="text-center text-danger" style={{ padding: '40px 20px' }}>
              {t('Histori sinyal ONT ini gagal dimuat. Pilih ulang ONT-nya untuk mencoba lagi.')}
            </div>
          ) : !historyData || !historyData.history || historyData.history.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '40px 20px', background: 'rgba(255,255,255,0.01)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border)' }}>
              {t('Belum ada data histori sinyal untuk ONT ini. Data histori dikumpulkan secara berkala setiap 10 menit oleh cron job.')}
            </div>
          ) : (
            <div>
              {/* Info Stats */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '20px' }}>
                <div className="card" style={{ padding: '12px 16px', background: 'rgba(255,255,255,0.02)' }}>
                  <div className="text-xs text-muted">{t('Sinyal Terakhir')}</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: getRxPowerColor(historyData.history[0]?.rxPower) }}>
                    {historyData.history[0]?.rxPower !== null ? t('{rxPower} dBm', { rxPower: historyData.history[0].rxPower }) : '-'}
                  </div>
                </div>
                <div className="card" style={{ padding: '12px 16px', background: 'rgba(255,255,255,0.02)' }}>
                  <div className="text-xs text-muted">{t('Threshold Warning')}</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--warning)' }}>
                    {t('{warn} dBm', { warn: historyData.thresholds.warn })}</div>
                </div>
                <div className="card" style={{ padding: '12px 16px', background: 'rgba(255,255,255,0.02)' }}>
                  <div className="text-xs text-muted">{t('Threshold Critical')}</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--danger)' }}>
                    {t('{crit} dBm', { crit: historyData.thresholds.crit })}</div>
                </div>
              </div>

              {/* Chart */}
              {mounted && (
                <div style={{ width: '100%', height: '350px', marginTop: '10px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={[...historyData.history].reverse().map(h => ({
                        waktu: formatDateTime(h.recordedAt, lang),
                        'Rx Power': h.rxPower,
                        'Tx Power': h.txPower
                      }))}
                      margin={{ top: 20, right: 30, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.08)" />
                      <XAxis dataKey="waktu" stroke="var(--text-muted)" fontSize={11} tickLine={false} />
                      <YAxis
                        stroke="var(--text-muted)"
                        fontSize={11}
                        domain={['auto', 'auto']}
                        tickLine={false}
                        unit=" dBm"
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--card-bg, #111)',
                          borderColor: 'var(--border)',
                          borderRadius: '8px',
                          color: 'var(--foreground)'
                        }}
                      />
                      <Legend />
                      <ReferenceLine y={historyData.thresholds.warn} stroke="var(--warning)" strokeDasharray="5 5" label={{ value: 'Warning', fill: 'var(--warning)', position: 'insideTopLeft', fontSize: 10 }} />
                      <ReferenceLine y={historyData.thresholds.crit} stroke="var(--danger)" strokeDasharray="5 5" label={{ value: 'Critical', fill: 'var(--danger)', position: 'insideTopLeft', fontSize: 10 }} />
                      <Line
                        type="monotone"
                        dataKey="Rx Power"
                        stroke="#6366f1"
                        strokeWidth={3}
                        activeDot={{ r: 8 }}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'ztp' && (
        <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{t('⚙️ Auto ZTP (Zero-Touch Provisioning) Profiles')}</h3>
              <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
                {t('Atur konfigurasi otomatis untuk mendeteksi dan mengaktivasi ONT baru secara mandiri berdasarkan Port PON.')}
              </p>
            </div>
            {!showZtpForm && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setEditingZtpId(null);
                  setZtpPonPort('ALL');
                  if (routers.length > 0) setZtpRouterId(routers[0].id);
                  if (packages.length > 0) setZtpPackageId(packages[0].id);
                  setZtpVlanId(100);
                  setZtpLineProfile('ZTP-LINE');
                  setZtpSrvProfile('ZTP-SRV');
                  setZtpOmciMode('router');
                  setZtpEnableHotspot(false);
                  setZtpHotspotVlanId('');
                  setZtpHotspotSsid('');
                  setZtpIsEnabled(true);
                  setShowZtpForm(true);
                }}
              >
                {t('➕ Tambah Profil Baru')}
              </button>
            )}
          </div>

          {ztpError && (
            <div style={{
              padding: '12px 16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.15)',
              color: 'var(--danger)',
              fontSize: '13px'
            }}>
              ⚠️ {t(ztpError)}
            </div>
          )}

          {showZtpForm ? (
            <form onSubmit={handleSaveZtp} className="card animate-in" style={{ padding: '20px', background: 'rgba(255,255,255,0.01)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
                {editingZtpId ? t('Edit Profil ZTP') : t('Buat Profil ZTP Baru')}
              </h4>
              
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('PON Port')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={t('ALL atau 1/1/1')}
                    value={ztpPonPort}
                    onChange={(e) => setZtpPonPort(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                    required
                  />
                  <span className="text-xs text-muted" style={{ display: 'block', marginTop: '4px' }}>{t('Gunakan "ALL" untuk mencocokkan semua port PON di OLT ini.')}</span>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('Router MikroTik Target')}
                  </label>
                  <select
                    className="form-select"
                    value={ztpRouterId}
                    onChange={(e) => setZtpRouterId(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                    required
                  >
                    <option value="">{t('-- Pilih Router --')}</option>
                    {routers.map(r => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('Paket PPPoE Default')}
                  </label>
                  <select
                    className="form-select"
                    value={ztpPackageId}
                    onChange={(e) => setZtpPackageId(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                    required
                  >
                    <option value="">{t('-- Pilih Paket --')}</option>
                    {packages.map(p => (
                      <option key={p.id} value={p.id}>{p.name} ({p.profileName})</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('VLAN ID PPPoE')}
                  </label>
                  <input
                    type="number"
                    className="form-input"
                    value={ztpVlanId}
                    onChange={(e) => setZtpVlanId(parseInt(e.target.value) || 100)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('Line Profile OLT')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={ztpLineProfile}
                    onChange={(e) => setZtpLineProfile(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('Service Profile OLT')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={ztpSrvProfile}
                    onChange={(e) => setZtpSrvProfile(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                    {t('Mode OMCI (ONT)')}
                  </label>
                  <select
                    className="form-select"
                    value={ztpOmciMode}
                    onChange={(e) => setZtpOmciMode(e.target.value as 'router' | 'bridge')}
                    style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                  >
                    <option value="router">{t('Router (PPPoE Dialer di ONT)')}</option>
                    <option value="bridge">{t('Bridge (PPPoE Dialer di Router/AP Pelanggan)')}</option>
                  </select>
                </div>

                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '28px' }}>
                  <input
                    type="checkbox"
                    id="ztpIsEnabled"
                    checked={ztpIsEnabled}
                    onChange={(e) => setZtpIsEnabled(e.target.checked)}
                  />
                  <label htmlFor="ztpIsEnabled" style={{ fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                    {t('Aktifkan Auto-ZTP Untuk PON Port Ini')}
                  </label>
                </div>
              </div>

              {/* Hotspot (SSID 2 / Multi-SSID) Settings */}
              <div style={{
                marginTop: '8px',
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(99, 102, 241, 0.04)',
                border: '1px solid rgba(99, 102, 241, 0.1)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="ztpEnableHotspot"
                    checked={ztpEnableHotspot}
                    onChange={(e) => setZtpEnableHotspot(e.target.checked)}
                  />
                  <label htmlFor="ztpEnableHotspot" style={{ fontSize: '14px', fontWeight: 700, cursor: 'pointer', color: 'var(--primary)' }}>
                    {t('📶 Aktifkan Hotspot Voucher (Multi-SSID)')}
                  </label>
                </div>

                {ztpEnableHotspot && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginTop: '4px' }} className="animate-in">
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                        {t('VLAN ID Hotspot')}
                      </label>
                      <input
                        type="number"
                        className="form-input"
                        placeholder={t('Contoh: 200')}
                        value={ztpHotspotVlanId}
                        onChange={(e) => setZtpHotspotVlanId(e.target.value)}
                        style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                        required={ztpEnableHotspot}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600, fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                        {t('Nama SSID Hotspot (WiFi Kedua)')}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder={t('Contoh: Net.Bill Hotspot@Gratis')}
                        value={ztpHotspotSsid}
                        onChange={(e) => setZtpHotspotSsid(e.target.value)}
                        style={{ width: '100%', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'rgba(255,255,255,0.02)', color: 'var(--foreground)' }}
                        required={ztpEnableHotspot}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setShowZtpForm(false)}>
                  {t('Batal')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={loadingZtp}>
                  {loadingZtp ? t('Menyimpan...') : t('Simpan Profil')}
                </button>
              </div>
            </form>
          ) : (
            <>
              {loadingZtp ? (
                <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Memuat konfigurasi ZTP...')}</div>
              ) : ztpProfiles.length === 0 ? (
                <div className="text-center text-muted" style={{ padding: '40px', background: 'rgba(255,255,255,0.01)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border)' }}>
                  <div style={{ fontSize: '28px', marginBottom: '8px' }}>⚡</div>
                  <div style={{ fontWeight: 700 }}>{t('Belum Ada Profil Auto-ZTP')}</div>
                  <p className="text-xs">{t('Klik "Tambah Profil Baru" untuk mengotomatisasi registrasi ONT baru secara instan.')}</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.01)' }}>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('PON Port')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Router Target')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Paket Default')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('PPPoE VLAN')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Hotspot Multi-SSID')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px' }}>{t('Status')}</th>
                        <th style={{ padding: '12px 14px', fontSize: '13px', textAlign: 'right' }}>{t('Aksi')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ztpProfiles.map(p => (
                        <tr key={p.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '12px 14px', fontWeight: 700 }}>
                            {p.ponPort}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px' }}>
                            {p.router?.name || '-'}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px' }}>
                            {p.package?.name || '-'}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px' }}>{t('VLAN {vlanId}', { vlanId: p.vlanId })}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px' }}>
                            {p.enableHotspot ? (
                              <span style={{ color: 'var(--primary)', fontWeight: 600 }}>{t('✅ SSID: {hotspotSsid} (VLAN {hotspotVlanId})', { hotspotSsid: p.hotspotSsid ?? '', hotspotVlanId: p.hotspotVlanId ?? '-' })}</span>
                            ) : (
                              <span className="text-muted">{t('Nonaktif')}</span>
                            )}
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <span className={`badge ${p.isEnabled ? 'badge-online' : 'badge-offline'}`}>
                              <span className="badge-dot" />
                              {p.isEnabled ? t('Aktif') : t('Nonaktif')}
                            </span>
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <button
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setEditingZtpId(p.id);
                                  setZtpPonPort(p.ponPort);
                                  setZtpRouterId(p.routerId);
                                  setZtpPackageId(p.packageId);
                                  setZtpVlanId(p.vlanId);
                                  setZtpLineProfile(p.lineProfile || 'ZTP-LINE');
                                  setZtpSrvProfile(p.srvProfile || 'ZTP-SRV');
                                  setZtpOmciMode(p.omciMode || 'router');
                                  setZtpEnableHotspot(p.enableHotspot);
                                  setZtpHotspotVlanId(p.hotspotVlanId?.toString() || '');
                                  setZtpHotspotSsid(p.hotspotSsid || '');
                                  setZtpIsEnabled(p.isEnabled);
                                  setShowZtpForm(true);
                                }}
                              >
                                {t('Edit')}
                              </button>
                              <button
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--danger)' }}
                                onClick={() => handleDeleteZtp(p.id)}
                              >
                                {t('Hapus')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Registration Modal */}
      {showRegModal && (
        <RegisterModal
          oltId={oltId}
          prefillSn={regSn}
          prefillPon={regPon}
          onClose={() => setShowRegModal(false)}
          onSuccess={handleRegSuccess}
        />
      )}
    </div>
  );
}
