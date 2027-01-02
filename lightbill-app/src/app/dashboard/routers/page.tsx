'use client';
import { useLanguage } from '@/components/LanguageProvider';
import type { SystemResource } from '@/lib/mikrotik';
import { useEffect, useState, useCallback, useRef } from 'react';
import { apiFetch, formatDateTime } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface RouterNode {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
  version: string;
  bridgeUrl: string | null;
  publicHost: string | null;
  publicPort: number | null;
  vpnHost: string | null;
  vpnPort: number | null;
  tunnelUrl: string | null;
  connectionMode: string;
  location: string | null;
  notes: string | null;
  authMode: string;
  radiusSecret: string | null;
  nasIpAddress: string | null;
  coaPort: number | null;
  isOnline: boolean;
  lastCheck: string | null;
  _count: { customers: number };
}

const getModeLabel = (mode: string) => {
  switch (mode) {
    case 'local': return 'Lokal Only';
    case 'public': return 'Publik Only';
    case 'vpn': return 'VPN Only';
    case 'tunnel': return 'Tunnel Only';
    case 'simulation': return 'Simulasi';
    case 'tunnel-api': return 'API via Tunnel';
    case 'api': return 'API Langsung';
    case 'auto':
    default: return 'Auto Routing';
  }
};

const getModeStyle = (mode: string) => {
  switch (mode) {
    case 'local':
      return { bg: 'var(--info-bg)', fg: 'var(--info)', border: 'hsla(var(--clr-info) / 0.3)' };
    case 'public':
      return { bg: 'hsla(var(--clr-primary) / 0.15)', fg: 'var(--primary)', border: 'hsla(var(--clr-primary) / 0.3)' };
    case 'vpn':
      return { bg: 'var(--purple-bg)', fg: 'var(--purple)', border: 'hsla(var(--clr-purple) / 0.3)' };
    case 'tunnel':
      return { bg: 'var(--warning-bg)', fg: 'var(--warning)', border: 'hsla(var(--clr-warning) / 0.3)' };
    case 'simulation':
      return { bg: 'var(--success-bg)', fg: 'var(--success)', border: 'hsla(var(--clr-success) / 0.3)' };
    case 'tunnel-api':
      return { bg: 'var(--success-bg)', fg: 'var(--success)', border: 'hsla(var(--clr-success) / 0.3)' };
    case 'api':
      return { bg: 'var(--purple-bg)', fg: 'var(--purple)', border: 'hsla(var(--clr-purple) / 0.3)' };
    case 'auto':
    default:
      return { bg: 'hsla(var(--clr-secondary) / 0.15)', fg: 'hsl(var(--clr-secondary))', border: 'hsla(var(--clr-secondary) / 0.3)' };
  }
};

export default function RoutersPage() {
  const { lang, t } = useLanguage();
  const [routers, setRouters] = useState<RouterNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<RouterNode | null>(null);
  const [form, setForm] = useState({
    name: '',
    host: '',
    port: 443,
    username: 'admin',
    password: '',
    version: 'v7',
    bridgeUrl: '',
    publicHost: '',
    publicPort: '',
    vpnHost: '',
    vpnPort: '',
    tunnelUrl: '',
    connectionMode: 'auto',
    location: '',
    notes: '',
    authMode: 'local',
    radiusSecret: '',
    nasIpAddress: '',
    coaPort: '3799',
  });

  // State to track ping/test loading and status per router ID
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; message: string } | null>(null);

  // State for modal test connection
  const [modalTesting, setModalTesting] = useState(false);
  const [modalTestResult, setModalTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // System resource states for live monitoring
  const [expandedResources, setExpandedResources] = useState<Record<string, SystemResource | null>>({});
  const [resourceLoading, setResourceLoading] = useState<Record<string, boolean>>({});
  const [resourceError, setResourceError] = useState<Record<string, string | null>>({});

  const formatBytes = (bytes: number) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const dm = 1;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  };

  const toggleResources = async (id: string) => {
    if (expandedResources[id]) {
      setExpandedResources(prev => ({ ...prev, [id]: null }));
      return;
    }
    setResourceLoading(prev => ({ ...prev, [id]: true }));
    setResourceError(prev => ({ ...prev, [id]: null }));
    try {
      const res = await apiFetch(`/api/routers/${id}/resource`);
      const data = await res.json();
      if (data.success) {
        setExpandedResources(prev => ({ ...prev, [id]: data.resources }));
      } else {
        setResourceError(prev => ({ ...prev, [id]: data.error || 'Gagal memuat info router.' }));
      }
    } catch (err) {
      setResourceError(prev => ({ ...prev, [id]: errorMessage(err) || 'Terjadi kesalahan jaringan.' }));
    } finally {
      setResourceLoading(prev => ({ ...prev, [id]: false }));
    }
  };

  const load = useCallback(async () => {
    try {
      const r = await apiFetch('/api/routers');
      if (r.ok) {
        setRouters(await r.json());
      }
    } catch (err) {
      console.error('Gagal mengambil data router:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      host: '',
      port: 443,
      username: 'admin',
      password: '',
      version: 'v7',
      bridgeUrl: '',
      publicHost: '',
      publicPort: '',
      vpnHost: '',
      vpnPort: '',
      tunnelUrl: '',
      connectionMode: 'auto',
      location: '',
      notes: '',
      authMode: 'local',
      radiusSecret: '',
      nasIpAddress: '',
      coaPort: '3799',
    });
    setModalTestResult(null);
    setShowModal(true);
  };

  const openEdit = (r: RouterNode) => {
    setEditing(r);
    setForm({
      name: r.name,
      host: r.host,
      port: r.port,
      username: r.username,
      password: r.password,
      version: r.version,
      bridgeUrl: r.bridgeUrl || '',
      publicHost: r.publicHost || '',
      publicPort: r.publicPort !== null && r.publicPort !== undefined ? String(r.publicPort) : '',
      vpnHost: r.vpnHost || '',
      vpnPort: r.vpnPort !== null && r.vpnPort !== undefined ? String(r.vpnPort) : '',
      tunnelUrl: r.tunnelUrl || '',
      connectionMode: r.connectionMode || 'auto',
      location: r.location || '',
      notes: r.notes || '',
      authMode: r.authMode || 'local',
      radiusSecret: r.radiusSecret || '',
      nasIpAddress: r.nasIpAddress || '',
      coaPort: r.coaPort !== null && r.coaPort !== undefined ? String(r.coaPort) : '3799',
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
      const method = editing ? 'PUT' : 'POST';
      const body = editing ? { ...form, id: editing.id } : form;
      const res = await apiFetch('/api/routers', { method, body: JSON.stringify(body) });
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
    if (!confirm(t('Hapus router "{name}"? Router yang masih dipakai pelanggan, voucher, atau pendaftaran tidak bisa dihapus.', { name }))) return;
    try {
      const res = await apiFetch('/api/routers', { method: 'DELETE', body: JSON.stringify({ id }) });
      if (res.ok) load();
      else alert(t('Gagal menghapus: {kesalahan}', { kesalahan: t((await res.json().catch(() => null))?.error || 'Terjadi kesalahan') }));
    } catch (err) {
      alert(t('Gagal menghapus: {err}', { err: t(errorMessage(err)) }));
    }
  };

  // Test connection for a saved router card
  const testConnection = async (id: string) => {
    setPingingId(id);
    setTestResult(null);
    try {
      const res = await apiFetch(`/api/routers/test?id=${id}`);
      const data = await res.json();
      if (data.isOnline) {
        setTestResult({ id, success: true, message: 'Koneksi Sukses! Router Online.' });
      } else {
        setTestResult({ id, success: false, message: data.error || 'Router Offline / Gagal tersambung.' });
      }
      load(); // Reload to update online badges
    } catch (err) {
      setTestResult({ id, success: false, message: errorMessage(err) || 'Koneksi Gagal.' });
    } finally {
      setPingingId(null);
    }
  };

  // Test connection in Add/Edit modal (unsaved form values)
  const testModalConnection = async () => {
    setModalTesting(true);
    setModalTestResult(null);
    try {
      const res = await apiFetch('/api/routers/test', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.isOnline) {
        setModalTestResult({ success: true, message: 'Koneksi Sukses! MikroTik merespon dengan baik.' });
      } else {
        setModalTestResult({ success: false, message: data.error || 'Koneksi Gagal! Periksa host, port, username, password.' });
      }
    } catch (err) {
      setModalTestResult({ success: false, message: errorMessage(err) || 'Koneksi Gagal.' });
    } finally {
      setModalTesting(false);
    }
  };

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Daftar MikroTik Router')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>{t('Kelola koneksi REST API v7 dan PHP Bridge v6 ke router Anda.')}</p>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>{t('+ Tambah Router')}</button>
      </div>

      {loading ? (
        <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Memuat data router...')}</div>
      ) : routers.length === 0 ? (
        <div className="card text-center text-muted" style={{ padding: '60px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>🔌</div>
          <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{t('Belum Ada Router Terdaftar')}</div>
          <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>{t('Hubungkan router MikroTik pertama Anda untuk memulai manajemen pelanggan PPPoE.')}</p>
          <button className="btn btn-primary btn-sm" onClick={openAdd} style={{ margin: '0 auto' }}>{t('+ Tambah Router Sekarang')}</button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '20px' }}>
          {routers.map(r => (
            <div className="card hover-trigger" key={r.id} style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '210px' }}>
              <div style={{ position: 'absolute', top: '16px', right: '16px', display: 'flex', gap: '6px' }}>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => openEdit(r)} title={t('Edit Router')}>✏️</button>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => del(r.id, r.name)} title={t('Hapus Router')}>🗑️</button>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px', paddingRight: '90px' /* the edit and delete buttons */ }}>
                  <div style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: 'var(--radius-md)',
                    background: r.isOnline ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                    color: r.isOnline ? 'var(--success)' : 'var(--danger)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '20px',
                    border: `1px solid ${r.isOnline ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`
                  }}>
                    📶
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '16px', color: 'var(--foreground)' }}>{r.name}</div>
                    <div className="text-sm text-muted" style={{ fontFamily: 'var(--font-mono)' }}>{r.host}:{r.port}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                  <span className={`badge badge-${r.isOnline ? 'online' : 'offline'}`}>
                    <span className="badge-dot" />{r.isOnline ? t('Online') : t('Offline')}
                  </span>
                  <span className={`badge badge-${r.version === 'v7' ? 'success' : 'info'}`} style={{ fontWeight: 'bold' }}>
                    {r.version.toUpperCase()}
                  </span>
                  <span className="badge badge-warning" style={{ color: 'var(--warning-text)' }}>{t('👥 {customers} Pelanggan', { customers: r._count.customers })}</span>
                  {(() => {
                    const style = getModeStyle(r.connectionMode || 'auto');
                    return (
                      <span className="badge" style={{
                        background: style.bg,
                        color: style.fg,
                        borderColor: style.border,
                        borderWidth: '1px',
                        borderStyle: 'solid',
                        fontWeight: 'bold'
                      }}>
                        ⚙️ {t(getModeLabel(r.connectionMode || 'auto'))}
                      </span>
                    );
                  })()}
                </div>

                {/* Configured channels indicator row */}
                <div style={{ display: 'flex', gap: '6px', marginBottom: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('Saluran:')}</span>
                  <span style={{
                    fontSize: '10px',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    color: 'var(--foreground)',
                    opacity: 0.9
                  }} title={t('Utama: {host}:{port}', { host: r.host, port: r.port })}>
                    {t('🏠 Utama')}
                  </span>
                  {r.publicHost && (
                    <span style={{
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: 'rgba(99, 102, 241, 0.15)',
                      border: '1px solid rgba(99, 102, 241, 0.3)',
                      color: 'var(--primary)',
                      opacity: 0.9
                    }} title={t('Publik: {publicHost}:{port}', { publicHost: r.publicHost, port: r.publicPort || r.port })}>
                      {t('🌐 Publik')}
                    </span>
                  )}
                  {r.vpnHost && (
                    <span style={{
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: 'var(--purple-bg)',
                      border: '1px solid hsla(var(--clr-purple) / 0.3)',
                      color: 'var(--purple)',
                      opacity: 0.9
                    }} title={t('VPN: {vpnHost}:{port}', { vpnHost: r.vpnHost, port: r.vpnPort || r.port })}>
                      {t('🔒 VPN')}
                    </span>
                  )}
                  {r.tunnelUrl && (
                    <span style={{
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: 'var(--warning-bg)',
                      border: '1px solid hsla(var(--clr-warning) / 0.3)',
                      color: 'var(--warning)',
                      opacity: 0.9
                    }} title={t('Tunnel: {tunnelUrl}', { tunnelUrl: r.tunnelUrl })}>
                      {t('⚡ Tunnel')}
                    </span>
                  )}
                </div>

                {r.location && (
                  <div className="text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                    📍 <span>{r.location}</span>
                  </div>
                )}
                {r.lastCheck && (
                  <div className="text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    🕒 <span>{t('Cek terakhir: {zoned}', { zoned: formatDateTime(r.lastCheck, lang) })}</span>
                  </div>
                )}
              </div>

              <div style={{ marginTop: '20px', borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ flex: 1, fontSize: '11px', padding: '6px 4px', justifyContent: 'center' }}
                    onClick={() => testConnection(r.id)}
                    disabled={pingingId === r.id}
                  >
                    {pingingId === r.id ? t('Menguji...') : t('🔌 Tes')}
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{
                      flex: 1,
                      fontSize: '11px',
                      padding: '6px 4px',
                      justifyContent: 'center',
                      background: expandedResources[r.id] ? 'rgba(99, 102, 241, 0.1)' : 'transparent',
                      borderColor: expandedResources[r.id] ? 'var(--primary)' : 'transparent'
                    }}
                    onClick={() => toggleResources(r.id)}
                    disabled={resourceLoading[r.id]}
                  >
                    {resourceLoading[r.id] ? t('Memuat...') : t('📊 Info')}
                  </button>
                  <a
                    href={`/dashboard/routers/${r.id}/sync`}
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1, fontSize: '11px', padding: '6px 4px', justifyContent: 'center', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                  >
                    {t('🔄 Sinkron')}
                  </a>
                </div>

                {testResult && testResult.id === r.id && (
                  <div style={{
                    fontSize: '11px',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: testResult.success ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                    color: testResult.success ? 'var(--success)' : 'var(--danger)',
                    border: `1px solid ${testResult.success ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                    marginTop: '4px'
                  }}>
                    {t(testResult.message)}
                  </div>
                )}

                {expandedResources[r.id] && (
                  <div style={{
                    marginTop: '12px',
                    padding: '12px',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    fontSize: '12px'
                  }} className="animate-in">
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                      <span>{t('Versi OS:')}</span>
                      <strong style={{ color: 'var(--foreground)' }}>{expandedResources[r.id]!.version}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                      <span>{t('Uptime:')}</span>
                      <strong style={{ color: 'var(--foreground)' }}>{expandedResources[r.id]!.uptime}</strong>
                    </div>

                    {/* CPU Progress Bar */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-muted)' }}>
                        <span>{t('Beban CPU:')}</span>
                        <span style={{ color: 'var(--foreground)', fontWeight: 'bold' }}>{expandedResources[r.id]!['cpu-load']}%</span>
                      </div>
                      <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%',
                          width: `${expandedResources[r.id]!['cpu-load']}%`,
                          background: expandedResources[r.id]!['cpu-load'] > 80 ? 'var(--danger)' : expandedResources[r.id]!['cpu-load'] > 50 ? 'var(--warning)' : 'var(--success)',
                          borderRadius: '3px',
                          transition: 'width 0.3s ease'
                        }} />
                      </div>
                    </div>

                    {/* RAM Progress Bar */}
                    {(() => {
                      const totalMem = expandedResources[r.id]!['total-memory'];
                      const freeMem = expandedResources[r.id]!['free-memory'];
                      const usedMem = totalMem - freeMem;
                      const ramPercent = totalMem > 0 ? (usedMem / totalMem) * 100 : 0;
                      return (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-muted)' }}>
                            <span>{t('Memori (RAM):')}</span>
                            <span style={{ color: 'var(--foreground)', fontWeight: 'bold' }}>{formatBytes(usedMem)} / {formatBytes(totalMem)} ({ramPercent.toFixed(0)}%)</span>
                          </div>
                          <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%',
                              width: `${ramPercent}%`,
                              background: ramPercent > 85 ? 'var(--danger)' : 'var(--primary)',
                              borderRadius: '3px',
                              transition: 'width 0.3s ease'
                            }} />
                          </div>
                        </div>
                      );
                    })()}

                    {/* HDD Progress Bar */}
                    {(() => {
                      const totalHdd = expandedResources[r.id]!['total-hdd-space'];
                      const freeHdd = expandedResources[r.id]!['free-hdd-space'];
                      const usedHdd = totalHdd - freeHdd;
                      const hddPercent = totalHdd > 0 ? (usedHdd / totalHdd) * 100 : 0;
                      return (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: 'var(--text-muted)' }}>
                            <span>{t('Penyimpanan (HDD):')}</span>
                            <span style={{ color: 'var(--foreground)', fontWeight: 'bold' }}>{formatBytes(usedHdd)} / {formatBytes(totalHdd)} ({hddPercent.toFixed(0)}%)</span>
                          </div>
                          <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%',
                              width: `${hddPercent}%`,
                              background: hddPercent > 90 ? 'var(--danger)' : 'var(--info)',
                              borderRadius: '3px',
                              transition: 'width 0.3s ease'
                            }} />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {resourceError[r.id] && (
                  <div style={{
                    fontSize: '11px',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(239, 68, 68, 0.1)',
                    color: 'var(--danger)',
                    border: '1px solid rgba(239, 68, 68, 0.2)',
                    marginTop: '8px'
                  }}>
                    ⚠️ {t(resourceError[r.id] ?? '')}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px', width: '90%' }}>
            <div className="modal-header">
              <h3>{editing ? t('Edit Router MikroTik') : t('Tambah Router MikroTik')}</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nama Router *')}</label>
                <input className="form-input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={t('Contoh: RB750Gr3 - NOC Utama')} />
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Host / IP Publik *')}</label>
                  <input className="form-input" value={form.host} onChange={e => setForm({ ...form, host: e.target.value })} placeholder={t('contoh: router.domain.com atau 103.x.x.x')} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Port API *')}</label>
                  <input className="form-input" type="number" value={form.port} onChange={e => setForm({ ...form, port: parseInt(e.target.value) || 0 })} />
                </div>
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Username *')}</label>
                  <input className="form-input" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Password *')}</label>
                  <input className="form-input" type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
                </div>
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Versi RouterOS *')}</label>
                  <select className="form-select" value={form.version} onChange={e => setForm({ ...form, version: e.target.value })}>
                    <option value="v7">{t('RouterOS v7 (HTTP REST API)')}</option>
                    <option value="v6">{t('RouterOS v6 (cPanel PHP Bridge)')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Lokasi Penempatan')}</label>
                  <input className="form-input" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} placeholder={t('Contoh: Tower ODP 1')} />
                </div>
              </div>
              
              {form.version === 'v6' && (
                <div className="form-group animate-in">
                  <label className="form-label" style={{ color: 'var(--warning-text)' }}>{t('PHP Bridge Proxy URL *')}</label>
                  <input className="form-input" value={form.bridgeUrl} onChange={e => setForm({ ...form, bridgeUrl: e.target.value })} placeholder={t('https://domain-anda.com/bridge.php')} />
                  <p className="text-sm text-muted" style={{ marginTop: '4px', fontSize: '11px' }}>
                    {t('Gunakan file')}{' '}<code>{t('public/bridge.php')}</code>{' '}{t('yang tersedia di folder proyek untuk dipasang pada server hosting cPanel Anda.')}
                  </p>
                </div>
              )}

              {/* Multi-Channel Failover Section */}
              <div style={{
                marginTop: '8px',
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}>
                <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {t('🌐 Konfigurasi Multi-Channel & Failover (Opsional)')}
                </h4>
                <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-secondary)' }}>
                  {t('Konfigurasikan jalur alternatif agar sistem tetap terhubung ke MikroTik Anda jika jalur utama terputus.')}
                </p>

                {/* Panduan Tambah Router untuk VPN Tunnel */}
                <div style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(59, 130, 246, 0.08)',
                  border: '1px solid rgba(59, 130, 246, 0.15)',
                  fontSize: '11px',
                  color: 'var(--text-secondary)',
                  lineHeight: '1.4',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}>
                  <span style={{ fontWeight: 600, color: '#60a5fa', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {t('ℹ️ Panduan Konfigurasi VPN Tunnel (Port 8728)')}
                  </span>
                  <span>
                    {t('Jika menggunakan VPN Tunnel gratis/berbayar (seperti')}{' '}<strong>{t('id.tunnel.my.id')}</strong>):
                  </span>
                  <span>
                    {t('1. Pilih Mode Koneksi:')}{' '}<strong>{t('"API Native via VPN Tunnel (port 8728)"')}</strong>.
                  </span>
                  <span>
                    {t('2. Pada form di bawah, isi')}{' '}<strong>{t('Host Tunnel (VPN Host)')}</strong>{' '}{t('dengan host tunnel (e.g.')}{' '}<code>{t('id.tunnel.my.id')}</code>).
                  </span>
                  <span>
                    {t('3. Isi')}{' '}<strong>{t('Port Tunnel (VPN Port)')}</strong>{' '}{t('dengan port khusus yang diberikan (e.g.')}{' '}<code>11242</code>{' '}{t('atau')}{' '}<code>12061</code>).
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">{t('Mode Koneksi (Routing Mode) *')}</label>
                  <select className="form-select" value={form.connectionMode} onChange={e => setForm({ ...form, connectionMode: e.target.value })}>
                    <option value="auto">{t('Auto (Failover Cerdas)')}</option>
                    <option value="local">{t('Lokal (Host/IP Utama Saja)')}</option>
                    <option value="public">{t('IP Publik / DDNS Saja')}</option>
                    <option value="vpn">{t('VPN HTTP REST / PHP Bridge')}</option>
                    <option value="tunnel">{t('Cloudflare Tunnel Saja')}</option>
                    <option value="tunnel-api">{t('API Native via VPN Tunnel (port 8728)')}</option>
                    <option value="api">{t('API Native Langsung (port 8728)')}</option>
                    <option value="simulation">{t('Simulasi (Sandbox)')}</option>
                  </select>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    {form.connectionMode === 'auto' && t('💡 Mencoba jalur Utama, Tunnel, Publik, lalu VPN secara berurutan sesuai kondisi hosting.')}
                    {form.connectionMode === 'local' && t('💡 Memaksa koneksi hanya melalui Host / IP Utama.')}
                    {form.connectionMode === 'public' && t('💡 Memaksa koneksi hanya melalui IP Publik / DDNS eksternal.')}
                    {form.connectionMode === 'vpn' && t('💡 Memaksa koneksi HTTP REST API (v7) atau proxy PHP Bridge (v6) melalui IP/Port VPN.')}
                    {form.connectionMode === 'tunnel' && t('💡 Memaksa koneksi hanya melalui Cloudflare Tunnel.')}
                    {form.connectionMode === 'tunnel-api' && t('💡 Memaksa koneksi API Native (port 8728) melalui VPN Tunnel pihak ketiga (seperti id.tunnel.my.id).')}
                    {form.connectionMode === 'api' && t('💡 Memaksa koneksi langsung menggunakan Port API Native (8728).')}
                    {form.connectionMode === 'simulation' && t('💡 Mode Sandbox simulasi tanpa menggunakan perangkat keras asli.')}
                  </span>
                </div>

                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">{t('Host / IP Publik')}</label>
                    <input className="form-input" value={form.publicHost} onChange={e => setForm({ ...form, publicHost: e.target.value })} placeholder={t('Contoh: 103.x.x.x atau ddns.net')} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t('Port Publik')}</label>
                    <input className="form-input" type="number" value={form.publicPort} onChange={e => setForm({ ...form, publicPort: e.target.value })} placeholder={'443'} />
                  </div>
                </div>

                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">{form.connectionMode === 'tunnel-api' ? t('Host Tunnel') : t('IP / Host VPN')}</label>
                    <input className="form-input" value={form.vpnHost} onChange={e => setForm({ ...form, vpnHost: e.target.value })} placeholder={form.connectionMode === 'tunnel-api' ? t('Contoh: id.tunnel.my.id') : t('Contoh: 10.x.x.x')} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{form.connectionMode === 'tunnel-api' ? t('Port Tunnel') : t('Port VPN')}</label>
                    <input className="form-input" type="number" value={form.vpnPort} onChange={e => setForm({ ...form, vpnPort: e.target.value })} placeholder={form.connectionMode === 'tunnel-api' ? '12061' : '443'} />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">{t('URL Cloudflare Tunnel')}</label>
                  <input className="form-input" value={form.tunnelUrl} onChange={e => setForm({ ...form, tunnelUrl: e.target.value })} placeholder={t('https://router-tunnel.your-lightbill-domain.com')} />
                </div>
              </div>

              {/* RADIUS Auth Mode Section */}
              <div style={{
                marginTop: '8px',
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}>
                <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {t('🔒 Mode Autentikasi (RADIUS / Lokal)')}
                </h4>
                <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-secondary)' }}>
                  {t('Pilih mode autentikasi untuk router ini. Mode lokal mem-push secret ke MikroTik. Mode RADIUS memusatkan autentikasi ke server Light.Bill.')}
                </p>

                <div className="form-group">
                  <label className="form-label">{t('Mode Autentikasi *')}</label>
                  <select className="form-select" value={form.authMode} onChange={e => setForm({ ...form, authMode: e.target.value })}>
                    <option value="local">{t('Local API Sync (Push PPP Secret)')}</option>
                    <option value="radius">{t('RADIUS Server Terpusat (rlm_rest)')}</option>
                  </select>
                </div>

                {form.authMode === 'radius' && (
                  <>
                    <div className="form-grid animate-in" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div className="form-group">
                        <label className="form-label">{t('RADIUS Secret *')}</label>
                        <input className="form-input" value={form.radiusSecret} onChange={e => setForm({ ...form, radiusSecret: e.target.value })} placeholder={t('Contoh: testing123')} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{t('NAS IP Address *')}</label>
                        <input className="form-input" value={form.nasIpAddress} onChange={e => setForm({ ...form, nasIpAddress: e.target.value })} placeholder={t('IP Publik/VPN MikroTik')} />
                      </div>
                    </div>
                    <div className="form-group animate-in">
                      <label className="form-label">{t('Port Change of Authorization (CoA)')}</label>
                      <input className="form-input" type="number" value={form.coaPort} onChange={e => setForm({ ...form, coaPort: e.target.value })} placeholder={'3799'} />
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                        {t('Port CoA MikroTik (biasanya 3799). Digunakan untuk disconnect user otomatis.')}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">{t('Catatan Router')}</label>
                <textarea className="form-input" style={{ minHeight: '60px', resize: 'vertical' }} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder={t('Opsional: Keterangan tambahan mengenai router ini...')} />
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
                disabled={modalTesting || !form.host || !form.username}
              >
                {modalTesting ? t('Menguji...') : t('🔌 Tes Koneksi')}
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-ghost" onClick={() => setShowModal(false)}>{t('Batal')}</button>
                <button className="btn btn-primary" onClick={save} disabled={!form.name || !form.host || !form.username}>
                  {t('Simpan Router')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
