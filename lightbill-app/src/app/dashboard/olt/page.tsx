'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { afterEffect } from '@/lib/after-effect';
import { useEffect, useState, useCallback, useRef } from 'react';
import { apiFetch, formatDateTime } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface OltNode {
  id: string;
  name: string;
  vendor: string;
  model: string | null;
  host: string;
  port: number;
  username: string;
  password?: string;
  enablePass?: string | null;
  protocol: string;
  connectMode: 'direct' | 'vpn' | 'bridge';
  vpnType: string | null;
  vpnNotes: string | null;
  agentUrl: string | null;
  agentToken?: string | null;
  isActive: boolean;
  createdAt: string;
  _count: { ontDevices: number };
}

interface OltSystemInfo { hostname?: string; version?: string }

interface ProblematicOnt {
  id: string;
  oltId: string;
  oltName: string;
  customerName: string;
  pppoeUser: string | null;
  sn: string;
  ponPort: string;
  onuId: number;
  status: string;
  rxPower: number | null;
  txPower: number | null;
  lastPolled: string | null;
  level: 'warning' | 'critical' | 'offline' | string;
  lastAlertLevel: string | null;
  lastAlertAt: string | null;
}

export default function OltPage() {
  const { lang, t } = useLanguage();
  const [olts, setOlts] = useState<OltNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<OltNode | null>(null);

  // Health related state
  const [activeTab, setActiveTab] = useState<'perangkat' | 'health'>('perangkat');
  const [healthData, setHealthData] = useState<{
    summary: { total: number; online: number; warning: number; critical: number; offline: number };
    problematicOnts: ProblematicOnt[];
  } | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [pollingAll, setPollingAll] = useState(false);
  const [pollingSingleId, setPollingSingleId] = useState<string | null>(null);
  
  const [form, setForm] = useState({
    name: '',
    vendor: 'simulation',
    model: '',
    host: '127.0.0.1',
    port: 23,
    username: 'admin',
    password: '',
    enablePass: '',
    protocol: 'telnet',
    connectMode: 'direct' as 'direct' | 'vpn' | 'bridge',
    vpnType: 'none',
    vpnNotes: '',
    agentUrl: '',
    agentToken: '',
    isActive: true,
  });

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; message: string; systemInfo?: OltSystemInfo } | null>(null);

  const [modalTesting, setModalTesting] = useState(false);
  const [modalTestResult, setModalTestResult] = useState<{ success: boolean; message: string; systemInfo?: OltSystemInfo } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/olt');
      if (res.ok) {
        setOlts(await res.json());
      }
    } catch (err) {
      console.error('Failed to load OLT devices:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const res = await apiFetch('/api/olt/health');
      if (res.ok) {
        setHealthData(await res.json());
      }
    } catch (err) {
      console.error('Failed to load health overview:', err);
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const triggerPollAll = async () => {
    if (!confirm(t('Apakah Anda yakin ingin memicu polling status pada seluruh OLT sekarang? Proses ini dapat memakan waktu beberapa saat.'))) return;
    setPollingAll(true);
    try {
      const res = await apiFetch('/api/olt/health', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        alert(t('Polling selesai! Berhasil mem-poll {polledCount} ONT dengan {errorCount} error.', { polledCount: data.polledCount, errorCount: data.errorCount }));
        loadHealth();
      } else {
        alert(t('Gagal memicu polling: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Gagal memicu polling: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setPollingAll(false);
    }
  };

  const pollSingleOnt = async (oltId: string, ontId: string) => {
    setPollingSingleId(ontId);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ont/${ontId}`);
      if (res.ok) {
        loadHealth();
      } else {
        const data = await res.json();
        alert(t('Gagal melakukan live check: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Gagal melakukan live check: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setPollingSingleId(null);
    }
  };

  useEffect(() => afterEffect(load), [load]);

  useEffect(() => {
    if (activeTab === 'health') return afterEffect(loadHealth);
  }, [activeTab, loadHealth]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      vendor: 'simulation',
      model: 'C320',
      host: '127.0.0.1',
      port: 23,
      username: 'admin',
      password: '',
      enablePass: '',
      protocol: 'telnet',
      connectMode: 'direct',
      vpnType: 'none',
      vpnNotes: '',
      agentUrl: '',
      agentToken: '',
      isActive: true,
    });
    setModalTestResult(null);
    setShowModal(true);
  };

  const openEdit = (olt: OltNode) => {
    setEditing(olt);
    setForm({
      name: olt.name,
      vendor: olt.vendor,
      model: olt.model || '',
      host: olt.host,
      port: olt.port,
      username: olt.username,
      password: olt.password || '',
      enablePass: olt.enablePass || '',
      protocol: olt.protocol,
      connectMode: olt.connectMode || 'direct',
      vpnType: olt.vpnType || 'none',
      vpnNotes: olt.vpnNotes || '',
      agentUrl: olt.agentUrl || '',
      agentToken: olt.agentToken || '',
      isActive: olt.isActive,
    });
    setModalTestResult(null);
    setShowModal(true);
  };

  // A second click would save twice.
  const busy = useRef(false);
  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const url = editing ? `/api/olt/${editing.id}` : '/api/olt';
      const method = editing ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(form),
      });

      if (res.ok) {
        setShowModal(false);
        load();
      } else {
        const data = await res.json();
        alert(t('Gagal menyimpan: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Gagal menyimpan: {err}', { err: t(errorMessage(err)) }));
    } finally {
      busy.current = false;
    }
  };

  const del = async (id: string, name: string) => {
    if (!confirm(t('Hapus OLT "{name}"? Seluruh data ONT pelanggan terdaftar di database untuk OLT ini juga akan terhapus!', { name }))) return;
    try {
      const res = await apiFetch(`/api/olt/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        load();
      } else {
        const err = await res.json();
        alert(t('Gagal menghapus: {error}', { error: t(err.error) }));
      }
    } catch (err) {
      console.error('Gagal menghapus OLT:', err);
    }
  };

  const testConnection = async (id: string) => {
    setTestingId(id);
    setTestResult(null);
    try {
      const res = await apiFetch(`/api/olt/${id}/test`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setTestResult({
          id,
          success: true,
          message: `Koneksi Sukses! Terhubung ke OLT ${data.systemInfo.hostname}`,
          systemInfo: data.systemInfo,
        });
      } else {
        setTestResult({
          id,
          success: false,
          message: data.error || 'Gagal terhubung ke perangkat OLT fisik.',
        });
      }
    } catch (err) {
      setTestResult({
        id,
        success: false,
        message: errorMessage(err) || 'Koneksi Gagal.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const testModalConnection = async () => {
    setModalTesting(true);
    setModalTestResult(null);
    try {
      // Create a temporary device to test connection
      const res = await apiFetch('/api/olt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...form, name: 'TEST_TEMP_CONN', isActive: false }),
      });
      const tempOlt = await res.json();
      if (res.ok && tempOlt.id) {
        // Run test on created temp ID
        let testData;
        try {
          testData = await (await apiFetch(`/api/olt/${tempOlt.id}/test`, { method: 'POST' })).json();
        } finally {
          // Also when the test itself breaks: the list must not keep a "TEST_TEMP_CONN".
          await apiFetch(`/api/olt/${tempOlt.id}`, { method: 'DELETE' });
        }

        if (testData.success) {
          setModalTestResult({
            success: true,
            message: `Koneksi Sukses! Terhubung ke OLT (${testData.systemInfo.hostname})`,
            systemInfo: testData.systemInfo,
          });
        } else {
          setModalTestResult({
            success: false,
            message: testData.error || 'Gagal terhubung ke OLT. Periksa kredensial.',
          });
        }
      } else {
        setModalTestResult({
          success: false,
          message: tempOlt.error || 'Gagal membuat instance koneksi uji.',
        });
      }
    } catch (err) {
      setModalTestResult({
        success: false,
        message: errorMessage(err) || 'Pengujian koneksi gagal.',
      });
    } finally {
      setModalTesting(false);
    }
  };

  const getConnectionModeBadge = (mode: string) => {
    switch (mode) {
      case 'bridge':
        return <span className="badge badge-info">{t('🌉 Bridge Agent')}</span>;
      case 'vpn':
        return <span className="badge badge-warning" style={{ color: 'var(--warning-text)' }}>{t('🔒 VPN Tunnel')}</span>;
      default:
        return <span className="badge badge-success">{t('🔌 Direct L3')}</span>;
    }
  };

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Sistem Monitoring OLT')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>{t('Pantau kesehatan sinyal optik ONT dan konfigurasi koneksi OLT GPON.')}</p>
        </div>
        {activeTab === 'perangkat' ? (
          <button className="btn btn-primary" onClick={openAdd}>{t('+ Tambah OLT')}</button>
        ) : (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-secondary btn-sm" onClick={loadHealth} disabled={loadingHealth || pollingAll}>
              {t('🔄 Refresh')}
            </button>
            <button className="btn btn-primary btn-sm" onClick={triggerPollAll} disabled={pollingAll || loadingHealth}>
              {pollingAll ? t('⏳ Polling...') : t('🩺 Poll Semua OLT')}
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div style={{
        display: 'flex',
        borderBottom: '1px solid var(--border)',
        gap: '24px',
        marginBottom: '4px'
      }}>
        <button
          onClick={() => setActiveTab('perangkat')}
          style={{
            padding: '12px 4px',
            fontSize: '14px',
            fontWeight: activeTab === 'perangkat' ? 700 : 500,
            color: activeTab === 'perangkat' ? 'var(--primary)' : 'var(--text-muted)',
            borderBottom: activeTab === 'perangkat' ? '2px solid var(--primary)' : '2px solid transparent',
            background: 'none',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
        >{t('🔌 Perangkat OLT ({n})', { n: olts.length })}</button>
        <button
          onClick={() => setActiveTab('health')}
          style={{
            padding: '12px 4px',
            fontSize: '14px',
            fontWeight: activeTab === 'health' ? 700 : 500,
            color: activeTab === 'health' ? 'var(--primary)' : 'var(--text-muted)',
            borderBottom: activeTab === 'health' ? '2px solid var(--primary)' : '2px solid transparent',
            background: 'none',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
        >
          {t('🩺 Health Overview')}
        </button>
      </div>

      {activeTab === 'perangkat' ? (
        loading ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Memuat data OLT...')}</div>
        ) : olts.length === 0 ? (
          <div className="card text-center text-muted" style={{ padding: '60px' }}>
            <div style={{ fontSize: '32px', marginBottom: '12px' }}>⚡</div>
            <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{t('Belum Ada OLT Terdaftar')}</div>
            <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>{t('Hubungkan OLT GPON (ZTE, Huawei, VSOL, atau Simulasi) Anda untuk memulai zero-touch ONT provisioning.')}</p>
            <button className="btn btn-primary btn-sm" onClick={openAdd} style={{ margin: '0 auto' }}>{t('+ Tambah OLT Sekarang')}</button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '20px' }}>
            {olts.map(o => (
              <div className="card hover-trigger" key={o.id} style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '240px' }}>
                <div style={{ position: 'absolute', top: '16px', right: '16px', display: 'flex', gap: '6px' }}>
                  <button className="btn btn-ghost btn-sm btn-icon" onClick={() => openEdit(o)} title={t('Edit OLT')}>✏️</button>
                  <button className="btn btn-ghost btn-sm btn-icon" onClick={() => del(o.id, o.name)} title={t('Hapus OLT')}>🗑️</button>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: 'var(--radius-md)',
                      background: o.isActive ? 'rgba(99, 102, 241, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                      color: o.isActive ? 'var(--primary)' : 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '20px',
                      border: `1px solid ${o.isActive ? 'rgba(99, 102, 241, 0.25)' : 'rgba(148, 163, 184, 0.25)'}`
                    }}>
                      🔌
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '16px', color: 'var(--foreground)' }}>{o.name}</div>
                      <div className="text-sm text-muted" style={{ fontFamily: 'var(--font-mono)' }}>
                        {o.connectMode === 'bridge' ? (o.agentUrl || t('Bridge Mode')) : `${o.host}:${o.port}`}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                    <span className={`badge badge-${o.isActive ? 'online' : 'offline'}`}>
                      <span className="badge-dot" />{o.isActive ? t('Aktif') : t('Non-Aktif')}
                    </span>
                    <span className="badge badge-info" style={{ fontWeight: 'bold', textTransform: 'uppercase' }}>
                      {o.vendor}
                    </span>
                    {o.model && (
                      <span className="badge badge-success">
                        {o.model}
                      </span>
                    )}
                    <span className="badge badge-warning" style={{ color: 'var(--warning-text)' }}>{t('📡 {ontDevices} ONT', { ontDevices: o._count.ontDevices })}</span>
                    {getConnectionModeBadge(o.connectMode)}
                  </div>

                  <div className="text-xs text-muted" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {o.connectMode !== 'bridge' && (
                      <div>{t('Protokol:')}{' '}<span style={{ fontFamily: 'var(--font-mono)' }}>{o.protocol.toUpperCase()}</span></div>
                    )}
                    {o.connectMode === 'vpn' && o.vpnType && (
                      <div>{t('Tipe VPN:')}{' '}<span style={{ textTransform: 'uppercase', fontWeight: 600 }}>{o.vpnType}</span></div>
                    )}
                  </div>
                </div>

                <div style={{ marginTop: '20px', borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ flex: 1, fontSize: '11px', padding: '6px 4px', justifyContent: 'center' }}
                      onClick={() => testConnection(o.id)}
                      disabled={testingId === o.id}
                    >
                      {testingId === o.id ? t('Menguji...') : t('🔌 Tes Koneksi')}
                    </button>
                    <a
                      href={`/dashboard/olt/${o.id}`}
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1, fontSize: '11px', padding: '6px 4px', justifyContent: 'center', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                    >
                      {t('🔍 Detail & ONT')}
                    </a>
                  </div>

                  {testResult && testResult.id === o.id && (
                    <div style={{
                      fontSize: '11px',
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: testResult.success ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                      color: testResult.success ? 'var(--success)' : 'var(--danger)',
                      border: `1px solid ${testResult.success ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                      marginTop: '4px'
                    }}>
                      <div>{t(testResult.message)}</div>
                      {testResult.success && testResult.systemInfo && (
                        <div style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)' }}>
                          <div>{t('Hostname: {hostname}', { hostname: testResult.systemInfo.hostname ?? '-' })}</div>
                          <div>{t('Versi: {version}', { version: testResult.systemInfo.version ?? '-' })}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Health Overview Tab */
        loadingHealth && !healthData ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Memuat status kesehatan ONT...')}</div>
        ) : !healthData ? (
          <div className="card text-center text-muted" style={{ padding: '60px' }}>
            <div>{t('Tidak ada data status kesehatan. Klik "Poll Semua OLT" untuk memulai scanning pertama.')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Summary Cards */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '16px'
            }}>
              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(99, 102, 241, 0.12)', color: 'var(--primary)', padding: '10px', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  📡
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800 }}>{healthData.summary.total}</div>
                  <div className="text-xs text-muted">{t('Total Terdaftar')}</div>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', padding: '10px', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  ✅
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--success)' }}>{healthData.summary.online}</div>
                  <div className="text-xs text-muted">{t('Sinyal Normal')}</div>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(245, 158, 11, 0.12)', color: 'var(--warning)', padding: '10px', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  ⚠️
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--warning)' }}>{healthData.summary.warning}</div>
                  <div className="text-xs text-muted">{t('Sinyal Lemah (Warning)')}</div>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(239, 68, 68, 0.12)', color: 'var(--danger)', padding: '10px', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  🚨
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--danger)' }}>{healthData.summary.critical}</div>
                  <div className="text-xs text-muted">{t('Sinyal Kritis (Critical)')}</div>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(100, 116, 139, 0.12)', color: 'var(--text-muted)', padding: '10px', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  🔌
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-muted)' }}>{healthData.summary.offline}</div>
                  <div className="text-xs text-muted">{t('Offline / LOS')}</div>
                </div>
              </div>
            </div>

            {/* Problematic ONTs Table */}
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: '15px' }}>{t('Daftar ONT Bermasalah / Butuh Perhatian')}</div>
                <span className="badge badge-warning" style={{ color: 'var(--warning-text)' }}>
                  {t('{n} Perangkat Bermasalah', { n: healthData.problematicOnts.length })}</span>
              </div>

              {healthData.problematicOnts.length === 0 ? (
                <div style={{ padding: '40px', color: 'var(--text-muted)', textAlign: 'center' }}>
                  <div style={{ fontSize: '24px', marginBottom: '8px' }}>🎉</div>
                  <div style={{ fontWeight: 600, color: 'var(--foreground)' }}>{t('Seluruh ONT Sehat Walafiat!')}</div>
                  <p className="text-sm">{t('Tidak ada sinyal optik drop atau perangkat offline terdeteksi saat ini.')}</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('Pelanggan')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('OLT / Port')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('SN & ONU ID')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('Rx Power (Sinyal)')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('Status / Alert')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)' }}>{t('Terakhir Dipolling')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textAlign: 'right' }}>{t('Aksi')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {healthData.problematicOnts.map((ont) => {
                        let badgeColor = 'rgba(100, 116, 139, 0.1)';
                        let textColor = 'var(--text-muted)';
                        if (ont.level === 'critical') {
                          badgeColor = 'rgba(239, 68, 68, 0.15)';
                          textColor = 'var(--danger)';
                        } else if (ont.level === 'warning') {
                          badgeColor = 'rgba(245, 158, 11, 0.15)';
                          textColor = 'var(--warning)';
                        } else if (ont.level === 'offline') {
                          badgeColor = 'rgba(148, 163, 184, 0.2)';
                          textColor = 'var(--text-muted)';
                        }

                        return (
                          <tr key={ont.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.2s' }}>
                            <td style={{ padding: '14px 20px' }}>
                              <div style={{ fontWeight: 600 }}>{ont.customerName}</div>
                              {ont.pppoeUser && (
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{t('PPPoE: {pppoeUser}', { pppoeUser: ont.pppoeUser })}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '14px 20px' }}>
                              <div style={{ fontWeight: 500 }}>{ont.oltName}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('Port: {ponPort}', { ponPort: ont.ponPort })}</div>
                            </td>
                            <td style={{ padding: '14px 20px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
                              <div>{ont.sn || '-'}</div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('ONU ID: {onuId}', { onuId: ont.onuId ?? '-' })}</div>
                            </td>
                            <td style={{ padding: '14px 20px' }}>
                              {ont.rxPower !== null ? (
                                <span style={{
                                  padding: '4px 8px',
                                  borderRadius: 'var(--radius-sm)',
                                  backgroundColor: badgeColor,
                                  color: textColor,
                                  fontWeight: 700,
                                  fontSize: '13px'
                                }}>
                                  {t('{rxPower} dBm', { rxPower: ont.rxPower.toFixed(2) })}</span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>N/A</span>
                              )}
                            </td>
                            <td style={{ padding: '14px 20px' }}>
                              <span className={`badge badge-${ont.status === 'online' ? 'online' : 'offline'}`} style={{ textTransform: 'uppercase', fontSize: '10px' }}>
                                {ont.status}
                              </span>
                              {ont.lastAlertLevel && ont.lastAlertLevel !== 'normal' && (
                                <div style={{ fontSize: '10px', color: 'var(--danger)', marginTop: '4px' }}>{t('🚨 Alert: {lastAlertLevel}', { lastAlertLevel: ont.lastAlertLevel.toUpperCase() })}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '14px 20px', fontSize: '12px', color: 'var(--text-muted)' }}>
                              {ont.lastPolled ? formatDateTime(ont.lastPolled, lang) : '-'}
                            </td>
                            <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                              <button
                                className="btn btn-ghost btn-xs"
                                onClick={() => pollSingleOnt(ont.oltId, ont.id)}
                                disabled={pollingSingleId === ont.id}
                              >
                                {pollingSingleId === ont.id ? t('⌛ Live Checking...') : t('🔄 Live Check')}
                              </button>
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
        )
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px', width: '90%' }}>
            <div className="modal-header">
              <h3>{editing ? t('Edit Perangkat OLT') : t('Tambah Perangkat OLT')}</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nama OLT *')}</label>
                <input className="form-input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={t('Contoh: OLT ZTE C320 Kantor Utama')} />
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Vendor *')}</label>
                  <select className="form-select" value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })}>
                    <option value="simulation">{t('Simulasi (Sandbox)')}</option>
                    <option value="zte">{t('ZTE GPON OLT (C300/C320)')}</option>
                    <option value="huawei">{t('Huawei GPON OLT (MA5608T/MA5683T)')}</option>
                    <option value="vsol">{t('VSOL GPON OLT (V1600G/V2802)')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Tipe/Model')}</label>
                  <input className="form-input" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} placeholder={t('Contoh: C320, MA5608T, V1600G')} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{t('Mode Konektivitas *')}</label>
                <select className="form-select" value={form.connectMode} onChange={e => setForm({ ...form, connectMode: e.target.value as OltNode['connectMode'] })}>
                  <option value="direct">{t('Direct L2/L3 Routing (IP Lokal/Publik Langsung)')}</option>
                  <option value="vpn">{t('VPN Tunnel (L2TP, OpenVPN, WireGuard)')}</option>
                  <option value="bridge">{t('OLT Bridge Agent (Bypass NAT / Port Forwarding)')}</option>
                </select>
              </div>

              {/* Dynamic Connectivity Mode Guide */}
              <div className="card" style={{
                padding: '12px 16px',
                background: form.connectMode === 'direct' 
                  ? 'rgba(16, 185, 129, 0.05)' 
                  : form.connectMode === 'vpn' 
                    ? 'rgba(245, 158, 11, 0.05)' 
                    : 'rgba(99, 102, 241, 0.05)',
                border: `1px solid ${
                  form.connectMode === 'direct' 
                    ? 'rgba(16, 185, 129, 0.2)' 
                    : form.connectMode === 'vpn' 
                      ? 'rgba(245, 158, 11, 0.2)' 
                      : 'rgba(99, 102, 241, 0.2)'
                }`,
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}>
                <div style={{
                  fontWeight: 700,
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: form.connectMode === 'direct' 
                    ? 'var(--success)' 
                    : form.connectMode === 'vpn' 
                      ? 'rgba(245, 158, 11, 0.9)' 
                      : 'var(--primary)'
                }}>
                  {form.connectMode === 'direct' && t('🔌 Mode 1: Direct L2/L3 Routing')}
                  {form.connectMode === 'vpn' && t('🔒 Mode 2: VPN Tunnel (Remote)')}
                  {form.connectMode === 'bridge' && t('🌉 Mode 3: OLT Bridge Agent (Bypass NAT)')}
                </div>
                <p style={{ margin: 0, fontSize: '12px', lineHeight: '1.5', color: 'var(--text-muted)' }}>
                  {form.connectMode === 'direct' && t('Cocok jika server LNB dan OLT berada dalam satu jaringan lokal atau memiliki routing langsung. Pastikan IP OLT dapat di-ping dan port CLI (Telnet/SSH) dapat diakses langsung tanpa hambatan firewall.')}
                  {form.connectMode === 'vpn' && t('Cocok untuk OLT cabang remote. Hubungkan router cabang ke router pusat via VPN (L2TP, OpenVPN, WireGuard), lalu pastikan rute menuju IP Management OLT di cabang tujuan sudah dideklarasikan.')}
                  {form.connectMode === 'bridge' && t('Solusi terbaik tanpa VPN dan IP Publik! Cukup deploy aplikasi Bridge Agent di Raspberry Pi / server lokal yang se-jaringan dengan OLT. Panduan instalasi dan deployment otomatis sistem dapat dilihat pada docs/olt_connectivity_guide.md.')}
                </p>
              </div>

              {form.connectMode === 'vpn' && (
                <div className="card" style={{ padding: '12px', background: 'rgba(245, 158, 11, 0.05)', border: '1px solid rgba(245, 158, 11, 0.2)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ color: 'var(--warning-text)' }}>{t('Tipe VPN Tunnel *')}</label>
                    <select className="form-select" value={form.vpnType} onChange={e => setForm({ ...form, vpnType: e.target.value })}>
                      <option value="none">{t('-- Pilih Tipe VPN --')}</option>
                      <option value="l2tp">{t('L2TP / IPsec')}</option>
                      <option value="ovpn">{t('OpenVPN')}</option>
                      <option value="wireguard">{t('WireGuard')}</option>
                      <option value="other">{t('Tipe VPN Lainnya')}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label" style={{ color: 'var(--warning-text)' }}>{t('Catatan / Konfigurasi VPN')}</label>
                    <textarea className="form-input" style={{ minHeight: '60px', resize: 'vertical' }} value={form.vpnNotes} onChange={e => setForm({ ...form, vpnNotes: e.target.value })} placeholder={t('Catatan alamat IP gateway VPN, port, dll...')} />
                  </div>
                </div>
              )}

              {form.connectMode === 'bridge' ? (
                <div className="card" style={{ padding: '12px', background: 'rgba(99, 102, 241, 0.05)', border: '1px solid rgba(99, 102, 241, 0.2)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ color: 'var(--primary)' }}>{t('URL Bridge Agent *')}</label>
                    <input className="form-input" value={form.agentUrl} onChange={e => setForm({ ...form, agentUrl: e.target.value })} placeholder={t('Contoh: http://192.168.10.200:9090 atau https://bridge.isp.net')} />
                  </div>
                  <div className="form-group">
                    <label className="form-label" style={{ color: 'var(--primary)' }}>{t('Access Token Bridge Agent *')}</label>
                    <input className="form-input" type="password" value={form.agentToken} onChange={e => setForm({ ...form, agentToken: e.target.value })} placeholder={t('Masukkan token akses Bridge Agent...')} />
                  </div>
                  <div className="text-xs text-muted">
                    💡 <strong>{t('Bridge Agent')}</strong>{' '}{t('adalah microservice ringan yang dipasang di dalam jaringan lokal OLT untuk menjembatani perintah CLI tanpa perlu VPN atau port forwarding.')}
                  </div>
                </div>
              ) : null}

              {form.connectMode !== 'bridge' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div className="form-group">
                      <label className="form-label">{t('Management IP / Host *')}</label>
                      <input className="form-input" value={form.host} onChange={e => setForm({ ...form, host: e.target.value })} placeholder={t('Contoh: 192.168.100.2')} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t('Port *')}</label>
                      <input className="form-input" type="number" value={form.port} onChange={e => setForm({ ...form, port: parseInt(e.target.value) || 23 })} />
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t('Protokol Management *')}</label>
                    <select className="form-select" value={form.protocol} onChange={e => setForm({ ...form, protocol: e.target.value })}>
                      <option value="telnet">{t('Telnet')}</option>
                      <option value="ssh">{t('SSH')}</option>
                    </select>
                  </div>
                </div>
              )}

              {form.connectMode === 'bridge' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div className="form-group">
                      <label className="form-label">{t('IP Lokal OLT (Dari Sisi Bridge) *')}</label>
                      <input className="form-input" value={form.host} onChange={e => setForm({ ...form, host: e.target.value })} placeholder={t('Contoh: 192.168.1.10')} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t('Port Lokal *')}</label>
                      <input className="form-input" type="number" value={form.port} onChange={e => setForm({ ...form, port: parseInt(e.target.value) || 23 })} />
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t('Protokol CLI Lokal *')}</label>
                    <select className="form-select" value={form.protocol} onChange={e => setForm({ ...form, protocol: e.target.value })}>
                      <option value="telnet">{t('Telnet')}</option>
                      <option value="ssh">{t('SSH')}</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Username CLI OLT *')}</label>
                  <input className="form-input" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Password CLI OLT *')}</label>
                  <input className="form-input" type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
                </div>
              </div>
              
              {(form.vendor === 'zte' || form.vendor === 'huawei' || form.vendor === 'vsol') && (
                <div className="form-group">
                  <label className="form-label">{t('Enable Password (Jika Diperlukan)')}</label>
                  <input className="form-input" type="password" value={form.enablePass} onChange={e => setForm({ ...form, enablePass: e.target.value })} placeholder={t('Masukkan password enable / super user...')} />
                </div>
              )}

              <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                <input type="checkbox" id="isActive" checked={form.isActive} onChange={e => setForm({ ...form, isActive: e.target.checked })} />
                <label htmlFor="isActive" style={{ fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}>{t('Aktifkan OLT ini untuk Integrasi Sistem')}</label>
              </div>

              {modalTestResult && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: modalTestResult.success ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                  color: modalTestResult.success ? 'var(--success)' : 'var(--danger)',
                  border: `1px solid ${modalTestResult.success ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                  fontSize: '13px'
                }}>
                  {t(modalTestResult.message)}
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                className="btn btn-ghost"
                onClick={testModalConnection}
                disabled={modalTesting || (form.connectMode === 'bridge' ? (!form.agentUrl || !form.agentToken) : !form.host) || !form.username}
              >
                {modalTesting ? t('Menguji...') : t('🔌 Tes Koneksi')}
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-ghost" onClick={() => setShowModal(false)}>{t('Batal')}</button>
                <button className="btn btn-primary" onClick={save} disabled={!form.name || (form.connectMode === 'bridge' ? (!form.agentUrl || !form.agentToken) : !form.host) || !form.username}>
                  {t('Simpan OLT')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
