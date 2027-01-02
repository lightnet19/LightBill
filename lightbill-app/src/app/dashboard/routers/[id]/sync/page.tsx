'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useState, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface CategoryItem {
  id?: string;
  dbId?: string;
  name?: string;
  username: string;
  password?: string;
  dbPassword?: string;
  mkPassword?: string;
  profile?: string;
  dbProfile?: string;
  mkProfile?: string;
  status?: string;
  dbStatus?: string;
  mkDisabled?: boolean;
  disabled?: boolean;
  comment?: string;
  phone?: string;
  mismatches?: {
    profile: boolean;
    password: boolean;
    status: boolean;
  };
}

interface SyncData {
  routerName: string;
  packages: Array<{ id: string; name: string; profileName: string }>;
  summary: {
    totalDb: number;
    totalMikrotik: number;
    match: number;
    onlyInDb: number;
    onlyInMikrotik: number;
    mismatched: number;
  };
  categories: {
    match: CategoryItem[];
    onlyInDb: CategoryItem[];
    onlyInMikrotik: CategoryItem[];
    mismatched: CategoryItem[];
  };
}

export default function RouterSyncPage() {
  const { t } = useLanguage();
  const params = useParams();
  const router = useRouter();
  const routerId = params.id as string;

  const [data, setData] = useState<SyncData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'onlyInDb' | 'onlyInMikrotik' | 'mismatched' | 'match'>('onlyInDb');

  // Loading states for individual rows
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  // Import Modal state
  const [importingItem, setImportingItem] = useState<CategoryItem | null>(null);
  const [importForm, setImportForm] = useState({ name: '', packageId: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/routers/${routerId}/sync`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
        // Automatically switch active tab if default is empty
        if (json.categories.onlyInDb.length === 0) {
          if (json.categories.mismatched.length > 0) setActiveTab('mismatched');
          else if (json.categories.onlyInMikrotik.length > 0) setActiveTab('onlyInMikrotik');
          else if (json.categories.match.length > 0) setActiveTab('match');
        }
      } else {
        const errJson = await res.json();
        setError(errJson.error || 'Gagal terhubung dengan router.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Gagal memuat data sinkronisasi.');
    } finally {
      setLoading(false);
    }
  }, [routerId]);

  // Push single DB customer to MikroTik
  const handlePush = async (customerId: string) => {
    setActionLoading(prev => ({ ...prev, [`push-${customerId}`]: true }));
    try {
      const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'push',
          payload: { customerId },
        }),
      });
      const resJson = await res.json();
      if (res.ok) {
        alert(t(resJson.message));
        loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(resJson.error) }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(prev => ({ ...prev, [`push-${customerId}`]: false }));
    }
  };

  // Push ALL DB customers to MikroTik
  const handlePushAll = async () => {
    if (!data || data.categories.onlyInDb.length === 0) return;
    if (!confirm(t('Apakah Anda yakin ingin mem-push semua {n} pelanggan ini ke MikroTik?', { n: data.categories.onlyInDb.length }))) return;

    setLoading(true);
    let successCount = 0;
    let failCount = 0;

    for (const item of data.categories.onlyInDb) {
      try {
        const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'push',
            payload: { customerId: item.id },
          }),
        });
        if (res.ok) successCount++;
        else failCount++;
      } catch {
        failCount++;
      }
    }

    alert(t("Proses selesai!\nSukses: {successCount} pelanggan\nGagal: {failCount} pelanggan", { successCount, failCount }));
    loadData();
  };

  // Fix single mismatched item on MikroTik
  const handleFix = async (customerId: string) => {
    setActionLoading(prev => ({ ...prev, [`fix-${customerId}`]: true }));
    try {
      const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'fix',
          payload: { customerId },
        }),
      });
      const resJson = await res.json();
      if (res.ok) {
        alert(t(resJson.message));
        loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(resJson.error) }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(prev => ({ ...prev, [`fix-${customerId}`]: false }));
    }
  };

  // Fix ALL mismatched items
  const handleFixAll = async () => {
    if (!data || data.categories.mismatched.length === 0) return;
    if (!confirm(t('Apakah Anda yakin ingin memperbaiki semua {n} profil pelanggan di MikroTik?', { n: data.categories.mismatched.length }))) return;

    setLoading(true);
    let successCount = 0;
    let failCount = 0;

    for (const item of data.categories.mismatched) {
      try {
        const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'fix',
            payload: { customerId: item.dbId },
          }),
        });
        if (res.ok) successCount++;
        else failCount++;
      } catch {
        failCount++;
      }
    }

    alert(t("Proses perbaikan selesai!\nSukses: {successCount} pelanggan\nGagal: {failCount} pelanggan", { successCount, failCount }));
    loadData();
  };

  // Delete orphaned secret from MikroTik directly
  const handleDeleteMk = async (username: string) => {
    if (!confirm(t('Hapus akun "{username}" langsung dari MikroTik? Akun ini tidak ada di database billing.', { username }))) return;
    setActionLoading(prev => ({ ...prev, [`del-${username}`]: true }));
    try {
      const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'delete_mk',
          payload: { username },
        }),
      });
      const resJson = await res.json();
      if (res.ok) {
        alert(t(resJson.message));
        loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(resJson.error) }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(prev => ({ ...prev, [`del-${username}`]: false }));
    }
  };

  // Open import modal
  const openImport = (item: CategoryItem) => {
    setImportingItem(item);
    setImportForm({
      name: item.comment ? item.comment.replace('LNB-', '') : item.username,
      packageId: data?.packages[0]?.id || '',
    });
  };

  // Confirm import into Database
  const handleImportSubmit = async () => {
    if (!importingItem) return;
    setActionLoading(prev => ({ ...prev, [`import-${importingItem.username}`]: true }));
    try {
      const res = await apiFetch(`/api/routers/${routerId}/sync/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'import',
          payload: {
            username: importingItem.username,
            password: importingItem.password,
            name: importForm.name,
            packageId: importForm.packageId,
          },
        }),
      });
      const resJson = await res.json();
      if (res.ok) {
        alert(t(resJson.message));
        setImportingItem(null);
        loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(resJson.error) }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(prev => ({ ...prev, [`import-${importingItem.username}`]: false }));
    }
  };

  const reloadOnLoadData = useEffectEvent(() => {
    loadData();
  });
  useEffect(() => afterEffect(reloadOnLoadData), [loadData]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <button className="btn btn-ghost btn-sm" onClick={() => router.push('/dashboard/routers')} style={{ marginBottom: '8px', padding: '4px 8px' }}>
            {t('← Kembali ke Router')}
          </button>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Sinkronisasi PPPoE: {routerName}', { routerName: loading ? t('Memuat...') : data?.routerName ?? '' })}
          </h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            {t('Bandingkan akun PPPoE di MikroTik vs database billing untuk memastikan tidak ada akun bodong atau profil salah.')}
          </p>
        </div>
        {!loading && !error && (
          <button className="btn btn-ghost btn-sm" onClick={loadData}>
            {t('🔄 Refresh Data')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Menghubungi MikroTik & menyinkronkan data...')}</div>
      ) : error ? (
        <div className="card text-center" style={{ padding: '40px', borderColor: 'var(--danger)' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>⚠️</div>
          <div style={{ fontWeight: 700, color: 'var(--danger)', marginBottom: '8px' }}>{t('Koneksi MikroTik Bermasalah')}</div>
          <p className="text-sm text-muted" style={{ maxWidth: '460px', margin: '0 auto 16px auto' }}>
            {t(error)}
          </p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
            <button className="btn btn-primary btn-sm" onClick={loadData}>{t('Coba Lagi')}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => router.push('/dashboard/routers')}>{t('Pengaturan Router')}</button>
          </div>
        </div>
      ) : data ? (
        <>
          {/* Summary Dashboard Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="text-sm text-muted">{t('Total DB Billing')}</span>
              <span style={{ fontSize: '24px', fontWeight: 800 }}>{data.summary.totalDb}</span>
            </div>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="text-sm text-muted">{t('Total MikroTik Secret')}</span>
              <span style={{ fontSize: '24px', fontWeight: 800 }}>{data.summary.totalMikrotik}</span>
            </div>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', borderColor: data.summary.onlyInDb > 0 ? 'rgba(245, 158, 11, 0.25)' : 'var(--border)' }}>
              <span className="text-sm text-muted" style={{ color: data.summary.onlyInDb > 0 ? 'var(--warning-text)' : 'var(--text-muted)' }}>{t('Belum di MikroTik')}</span>
              <span style={{ fontSize: '24px', fontWeight: 800, color: data.summary.onlyInDb > 0 ? 'var(--warning-text)' : 'var(--foreground)' }}>{data.summary.onlyInDb}</span>
            </div>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', borderColor: data.summary.mismatched > 0 ? 'rgba(239, 68, 68, 0.25)' : 'var(--border)' }}>
              <span className="text-sm text-muted" style={{ color: data.summary.mismatched > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{t('Mismatched Profile')}</span>
              <span style={{ fontSize: '24px', fontWeight: 800, color: data.summary.mismatched > 0 ? 'var(--danger)' : 'var(--foreground)' }}>{data.summary.mismatched}</span>
            </div>
          </div>

          {/* Tab Menu */}
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '8px', paddingBottom: '2px', overflowX: 'auto' }}>
            <button
              onClick={() => setActiveTab('onlyInDb')}
              style={{
                background: 'none',
                border: 'none',
                padding: '12px 16px',
                fontWeight: 700,
                fontSize: '14px',
                color: activeTab === 'onlyInDb' ? 'var(--primary)' : 'var(--text-muted)',
                borderBottom: activeTab === 'onlyInDb' ? '2px solid var(--primary)' : '2px solid transparent',
                cursor: 'pointer',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {t('Belum di MikroTik')}{' '}<span className="badge badge-warning" style={{ color: 'var(--warning-text)' }}>{data.summary.onlyInDb}</span>
            </button>
            <button
              onClick={() => setActiveTab('mismatched')}
              style={{
                background: 'none',
                border: 'none',
                padding: '12px 16px',
                fontWeight: 700,
                fontSize: '14px',
                color: activeTab === 'mismatched' ? 'var(--danger)' : 'var(--text-muted)',
                borderBottom: activeTab === 'mismatched' ? '2px solid var(--danger)' : '2px solid transparent',
                cursor: 'pointer',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {t('Mismatched')}{' '}<span className="badge badge-danger" style={{ background: 'rgba(239, 68, 68, 0.15)', color: 'var(--danger)' }}>{data.summary.mismatched}</span>
            </button>
            <button
              onClick={() => setActiveTab('onlyInMikrotik')}
              style={{
                background: 'none',
                border: 'none',
                padding: '12px 16px',
                fontWeight: 700,
                fontSize: '14px',
                color: activeTab === 'onlyInMikrotik' ? 'var(--primary)' : 'var(--text-muted)',
                borderBottom: activeTab === 'onlyInMikrotik' ? '2px solid var(--primary)' : '2px solid transparent',
                cursor: 'pointer',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {t('Hanya di MikroTik')}{' '}<span className="badge badge-info" style={{ color: 'var(--primary)' }}>{data.summary.onlyInMikrotik}</span>
            </button>
            <button
              onClick={() => setActiveTab('match')}
              style={{
                background: 'none',
                border: 'none',
                padding: '12px 16px',
                fontWeight: 700,
                fontSize: '14px',
                color: activeTab === 'match' ? 'var(--success)' : 'var(--text-muted)',
                borderBottom: activeTab === 'match' ? '2px solid var(--success)' : '2px solid transparent',
                cursor: 'pointer',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {t('Tersinkron')}{' '}<span className="badge badge-success" style={{ background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)' }}>{data.summary.match}</span>
            </button>
          </div>

          {/* TAB 1: Only in DB (Belum di MikroTik) */}
          {activeTab === 'onlyInDb' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ margin: 0, fontSize: '15px' }}>{t('Pelanggan terdaftar di DB Billing tapi belum dibuat di MikroTik')}</h4>
                {data.categories.onlyInDb.length > 0 && (
                  <button className="btn btn-primary btn-sm" onClick={handlePushAll}>
                    {t('🚀 Push Semua ke MikroTik')}
                  </button>
                )}
              </div>

              {data.categories.onlyInDb.length === 0 ? (
                <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Semua pelanggan DB sudah sinkron di MikroTik! ✨')}</div>
              ) : (
                <table style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>{t('Pelanggan')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Username PPPoE')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Password')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Profil / Paket')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Status Billing')}</th>
                      <th style={{ textAlign: 'right' }}>{t('Aksi')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.categories.onlyInDb.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 700 }}>
                          {item.name}
                          {item.phone && <div className="text-xs text-muted">{item.phone}</div>}
                        </td>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{item.username}</td>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{item.password}</td>
                        <td><span className="badge badge-info">{item.profile}</span></td>
                        <td>
                          <span className={`badge badge-${item.status === 'active' ? 'online' : 'offline'}`}>
                            {item.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-primary btn-xs"
                            onClick={() => handlePush(item.id!)}
                            disabled={actionLoading[`push-${item.id}`]}
                          >
                            {actionLoading[`push-${item.id}`] ? t('Memproses...') : t('Push ke MikroTik')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 2: Mismatched Profile / Credentials */}
          {activeTab === 'mismatched' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ margin: 0, fontSize: '15px' }}>{t('Ditemukan perbedaan konfigurasi antara DB Billing dengan MikroTik')}</h4>
                {data.categories.mismatched.length > 0 && (
                  <button className="btn btn-primary btn-sm" onClick={handleFixAll} style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}>
                    {t('🛠 Perbaiki Semua di MikroTik')}
                  </button>
                )}
              </div>

              {data.categories.mismatched.length === 0 ? (
                <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Tidak ada ketidakcocokan konfigurasi! 👏')}</div>
              ) : (
                <table style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>{t('Pelanggan')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Username PPPoE')}</th>
                      <th style={{ textAlign: 'center' }}>{t('Sandi (DB vs MK)')}</th>
                      <th style={{ textAlign: 'center' }}>{t('Profil PPP (DB vs MK)')}</th>
                      <th style={{ textAlign: 'center' }}>{t('Status (DB vs MK)')}</th>
                      <th style={{ textAlign: 'right' }}>{t('Aksi')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.categories.mismatched.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 700 }}>{item.name}</td>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{item.username}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span style={{
                            fontFamily: 'var(--font-mono)',
                            color: item.mismatches?.password ? 'var(--danger)' : 'inherit',
                            fontWeight: item.mismatches?.password ? 'bold' : 'normal'
                          }}>
                            {t('{dbPassword} vs {mkPassword}', { dbPassword: item.dbPassword ?? '-', mkPassword: item.mkPassword ?? '-' })}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`badge ${item.mismatches?.profile ? 'badge-danger' : 'badge-info'}`} style={{ marginRight: '6px' }}>
                            {item.dbProfile}
                          </span>
                          <span>{t('vs')}</span>
                          <span className="badge badge-ghost" style={{ marginLeft: '6px' }}>
                            {item.mkProfile}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`badge badge-${item.dbStatus === 'active' ? 'online' : 'offline'}`} style={{ marginRight: '6px' }}>
                            {item.dbStatus}
                          </span>
                          <span>{t('vs')}</span>
                          <span className={`badge badge-${!item.mkDisabled ? 'online' : 'offline'}`} style={{ marginLeft: '6px' }}>
                            {!item.mkDisabled ? t('Enabled') : t('Disabled')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-ghost btn-xs"
                            style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                            onClick={() => handleFix(item.dbId!)}
                            disabled={actionLoading[`fix-${item.dbId}`]}
                          >
                            {actionLoading[`fix-${item.dbId}`] ? t('Memproses...') : t('Perbaiki di MikroTik')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 3: Only in MikroTik (Hanya di MikroTik / Orphaned Secrets) */}
          {activeTab === 'onlyInMikrotik' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h4 style={{ margin: 0, fontSize: '15px' }}>{t('Daftar akun PPPoE di MikroTik yang TIDAK terdaftar di DB Billing Light.Bill')}</h4>

              {data.categories.onlyInMikrotik.length === 0 ? (
                <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Tidak ada akun liar di MikroTik router ini! 🛡️')}</div>
              ) : (
                <table style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>{t('Username PPPoE')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Password')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Profil / Kecepatan')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Comment MikroTik')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Status MikroTik')}</th>
                      <th style={{ textAlign: 'right' }}>{t('Aksi')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.categories.onlyInMikrotik.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{item.username}</td>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{item.password}</td>
                        <td><span className="badge badge-info">{item.profile}</span></td>
                        <td style={{ fontSize: '12px' }} className="text-muted">{item.comment || '-'}</td>
                        <td>
                          <span className={`badge badge-${!item.disabled ? 'online' : 'offline'}`}>
                            {!item.disabled ? t('Enabled') : t('Disabled')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn-primary btn-xs"
                            onClick={() => openImport(item)}
                            disabled={actionLoading[`import-${item.username}`]}
                          >
                            {t('📥 Impor ke DB')}
                          </button>
                          <button
                            className="btn btn-ghost btn-xs"
                            style={{ color: 'var(--danger)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                            onClick={() => handleDeleteMk(item.username)}
                            disabled={actionLoading[`del-${item.username}`]}
                          >
                            {actionLoading[`del-${item.username}`] ? t('Menghapus...') : t('Hapus')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 4: Matched (Sudah Sinkron) */}
          {activeTab === 'match' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h4 style={{ margin: 0, fontSize: '15px' }}>{t('Daftar akun PPPoE yang sudah sinkron sepenuhnya antara DB Billing & MikroTik')}</h4>

              {data.categories.match.length === 0 ? (
                <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Belum ada akun terverifikasi sinkron.')}</div>
              ) : (
                <table style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>{t('Nama Pelanggan')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Username PPPoE')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Profil / Paket')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Komentar')}</th>
                      <th style={{ textAlign: 'left' }}>{t('Status')}</th>
                      <th style={{ textAlign: 'right' }}>{t('Verifikasi')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.categories.match.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 700 }}>{item.name}</td>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{item.username}</td>
                        <td><span className="badge badge-success">{item.dbProfile}</span></td>
                        <td style={{ fontSize: '11px' }} className="text-muted">{item.comment}</td>
                        <td><span className="badge badge-online">{t('Sinkron')}</span></td>
                        <td style={{ textAlign: 'right', color: 'var(--success)', fontWeight: 800 }}>{t('✓ Cocok')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Modal Impor ke DB */}
          {importingItem && (
            <div className="modal-overlay" onClick={() => setImportingItem(null)}>
              <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px' }}>
                <div className="modal-header">
                  <h3>{t('Impor Akun PPPoE ke DB')}</h3>
                  <button className="modal-close" onClick={() => setImportingItem(null)}>✕</button>
                </div>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <p className="text-sm text-muted" style={{ marginBottom: '8px' }}>
                    {t('Buat profil pelanggan baru di Light.Bill menggunakan kredensial PPPoE dari router.')}
                  </p>
                  
                  <div className="form-group">
                    <label className="form-label">{t('Username PPPoE (MikroTik)')}</label>
                    <input className="form-input" value={importingItem.username} disabled style={{ fontFamily: 'var(--font-mono)', background: 'var(--border)' }} />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t('Sandi PPPoE (MikroTik)')}</label>
                    <input className="form-input" value={importingItem.password || ''} disabled style={{ fontFamily: 'var(--font-mono)', background: 'var(--border)' }} />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t('Nama Pelanggan *')}</label>
                    <input className="form-input" value={importForm.name} onChange={e => setImportForm({ ...importForm, name: e.target.value })} placeholder={t('Masukkan nama asli pelanggan...')} />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t('Paket Tagihan *')}</label>
                    <select className="form-select" value={importForm.packageId} onChange={e => setImportForm({ ...importForm, packageId: e.target.value })}>
                      {data.packages.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.profileName})</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button className="btn btn-ghost" onClick={() => setImportingItem(null)}>{t('Batal')}</button>
                  <button className="btn btn-primary" onClick={handleImportSubmit} disabled={!importForm.name || !importForm.packageId}>
                    {t('Impor Sekarang')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
