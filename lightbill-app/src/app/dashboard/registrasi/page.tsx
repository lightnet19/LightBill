'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { ispCountry, phoneExample } from '@/lib/isp-money';
import { useEffect, useRef, useState, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { extractNikDigits, normalizeNickname, pppoeUsername } from '@/lib/pppoe-username';
import { apiFetch, formatDateTime, getUser } from '@/lib/api';
import { Action, can } from '@/lib/permissions';
import { errorMessage } from '@/lib/errors';
import { copyText } from '@/lib/clipboard';

interface Registration {
  id: string;
  nameKtp: string;
  nickname: string;
  phone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  idType: string;
  idNumber: string;
  notes: string | null;
  odpId: string | null;
  odpPort: number | null;
  pppoeUser: string;
  pppoePass: string;
  billingMode: string;
  billingDayFixed: number;
  paymentType: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  package: { id: string; name: string; price: number; speed: string };
  router: { id: string; name: string };
  submitter: { id: string; name: string };
  reviewer: { id: string; name: string } | null;
  customer: { id: string; name: string; status: string } | null;
}

interface RouterOption { id: string; name: string; }
interface PackageOption { id: string; name: string; price: number; speed: string; }

interface OdpOption {
  id: string;
  name: string;
  capacity: number;
  customers: { odpPort: number | null }[];
}

/** Letters and digits an identity number needs before the PPPoE name can be shown. */
const minIdLength = () => (ispCountry() === 'ID' ? 12 : 3);

export default function RegistrasiPage() {
  const { lang, t, money, date } = useLanguage();
  const [user, setUser] = useState<{ id: string; name: string; role: string; tenantId: string } | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [routers, setRouters] = useState<RouterOption[]>([]);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [odps, setOdps] = useState<OdpOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [activeTab, setActiveTab] = useState<'pending' | 'all' | 'form' | 'config'>('pending');

  // Tenant Config State
  const [requireApproval, setRequireApproval] = useState(true);
  const [configSaving, setConfigSaving] = useState(false);

  // Form State
  const [form, setForm] = useState({
    nameKtp: '',
    nickname: '',
    phone: '',
    address: '',
    idType: 'KTP',
    idNumber: '',
    packageId: '',
    routerId: '',
    lat: '',
    lng: '',
    odpId: '',
    odpPort: '',
    billingMode: 'FIXED_DATE',
    billingDayFixed: '1',
    paymentType: 'pascabayar',
    notes: '',
    referralCode: '',
  });

  // Modals & Details
  const [rejectingReg, setRejectingReg] = useState<Registration | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvedResult, setApprovedResult] = useState<{
    customer: { name: string };
    registration: { pppoeUser: string | null; pppoePass: string | null };
    invoice: { totalAmount: number; dueDate: string; prorataNote?: string | null };
    activationText: string;
    routerProvisioned: boolean;
  } | null>(null);

  // Fetch registrations based on filters
  const latestLoad = useRef(0); // while typing, an earlier answer can arrive last
  const loadRegistrations = useCallback(async () => {
    const load = ++latestLoad.current;
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (filterStatus) params.set('status', filterStatus);

    try {
      const res = await apiFetch(`/api/field-registration?${params}`);
      if (res.ok) {
        const found = await res.json();
        if (load === latestLoad.current) setRegistrations(found);
      }
    } catch (err) {
      console.error('Failed to load registrations:', err);
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus]);

  // GPS Geolocator helper
  const handleGetLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setForm(prev => ({
            ...prev,
            lat: position.coords.latitude.toFixed(8),
            lng: position.coords.longitude.toFixed(8)
          }));
        },
        (error) => {
          alert(t('Gagal mengambil lokasi GPS: {message}', { message: error.message }));
        }
      );
    } else {
      alert(t('Browser tidak mendukung pendeteksi lokasi GPS.'));
    }
  };

  // Generate PPPoE credentials preview locally
  const pppoePreviewUser = normalizeNickname(form.nickname) && form.idNumber.length >= minIdLength()
    ? pppoeUsername(form.nickname, form.idNumber)
    : '[Isi nama panggilan & NIK KTP untuk melihat pratinjau]';

  // Submit new customer registration
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);

    try {
      const res = await apiFetch('/api/field-registration', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      const data = await res.json();

      if (res.ok) {
        alert(t(data.message || '') || t('Registrasi berhasil dikirim!'));
        
        // Reset form
        setForm(prev => ({
          ...prev,
          nameKtp: '',
          nickname: '',
          phone: '',
          address: '',
          idNumber: '',
          lat: '',
          lng: '',
          odpId: '',
          odpPort: '',
          notes: '',
          referralCode: '',
        }));

        // Switch to history tab
        if (user?.role === 'teknisi') {
          setActiveTab('all');
        } else {
          setActiveTab('pending');
        }
        loadRegistrations();
      } else {
        alert(t('Gagal: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(false);
    }
  };

  // Process manual approval
  const handleApprove = async (reg: Registration) => {
    if (!confirm(t('Setujui pendaftaran pelanggan "{nameKtp}" dan buat akun PPPoE "{pppoeUser}"?', { nameKtp: reg.nameKtp, pppoeUser: reg.pppoeUser }))) return;
    setActionLoading(true);
    try {
      const res = await apiFetch(`/api/field-registration/${reg.id}/approve`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        setApprovedResult({
          customer: data.customer,
          registration: data.registration,
          invoice: data.invoice,
          activationText: data.activationText,
          routerProvisioned: data.routerProvisioned !== false,
        });
        // Approved, but the router did not take the PPPoE account.
        if (data.routerProvisioned === false) alert(t(data.message || ''));
        loadRegistrations();
      } else {
        alert(t('Gagal menyetujui: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(false);
    }
  };

  // Process manual rejection
  const handleRejectSubmit = async () => {
    if (!rejectingReg) return;
    if (!rejectionReason.trim()) {
      alert(t('Alasan penolakan harus diisi.'));
      return;
    }
    setActionLoading(true);
    try {
      const res = await apiFetch(`/api/field-registration/${rejectingReg.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectionReason })
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message || '') || t('Pendaftaran ditolak.'));
        setRejectingReg(null);
        setRejectionReason('');
        loadRegistrations();
      } else {
        alert(t('Gagal menolak: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setActionLoading(false);
    }
  };

  // Update Tenant settings
  const handleSaveConfig = async () => {
    setConfigSaving(true);
    try {
      const res = await apiFetch('/api/tenant', {
        method: 'PUT',
        body: JSON.stringify({ requireAdminApproval: requireApproval })
      });
      const data = await res.json();
      if (res.ok) {
        alert(t('Pengaturan persetujuan registrasi berhasil disimpan.'));
      } else {
        alert(t('Gagal menyimpan: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setConfigSaving(false);
    }
  };

  // Copy receipt text to clipboard
  const handleCopyReceipt = async () => {
    if (!approvedResult) return;
    if (await copyText(approvedResult.activationText)) alert(t('Kopi teks aktivasi berhasil disalin ke clipboard!'));
  };

  const loadOnMount = useEffectEvent(() => {
    const u = getUser();
    setUser(u);

    // If technician, default tab to form
    if (u && u.role === 'teknisi') {
      setActiveTab('form');
    } else {
      setActiveTab('pending');
    }

    const loadLookups = async () => {
      try {
        const [rRes, pRes, tRes, oRes] = await Promise.all([
          apiFetch('/api/routers'),
          apiFetch('/api/packages'),
          // Only settings managers may read tenant settings; others keep the default.
          can(getUser(), Action.MANAGE_SETTINGS) ? apiFetch('/api/tenant') : Promise.resolve(null),
          can(getUser(), Action.VIEW_NETWORK) ? apiFetch('/api/network/odp') : Promise.resolve(null),
        ]);
        if (oRes?.ok) setOdps((await oRes.json()).odps);
        if (rRes.ok && pRes.ok) {
          const routersData = await rRes.json();
          // The server refuses voucher and inactive packages here.
          const packagesData = ((await pRes.json()) as (PackageOption & { type?: string; isActive?: boolean })[])
            .filter(p => p.type !== 'hotspot' && p.isActive !== false);
          setRouters(routersData);
          setPackages(packagesData);

          // Set default selected router and package
          if (routersData.length > 0) setForm(prev => ({ ...prev, routerId: routersData[0].id }));
          if (packagesData.length > 0) setForm(prev => ({ ...prev, packageId: packagesData[0].id }));
        }
        if (tRes?.ok) {
          const tenantData = await tRes.json();
          setRequireApproval(tenantData.requireAdminApproval ?? true);
        }
      } catch (err) {
        console.error('Failed to load lookup data:', err);
      }
    };

    loadLookups();
  });
  useEffect(() => afterEffect(loadOnMount), []);
  const reloadOnLoadRegistrationsUser = useEffectEvent(() => {
    if (user) {
      loadRegistrations();
    }
  });
  useEffect(() => afterEffect(reloadOnLoadRegistrationsUser), [loadRegistrations, user]);

  if (!user) return null;

  const statusBadges: Record<string, React.ReactNode> = {
    pending: <span className="badge badge-warning">{t('⏳ Pending')}</span>,
    approved: <span className="badge badge-success">{t('🟢 Disetujui')}</span>,
    rejected: <span className="badge badge-danger">{t('🔴 Ditolak')}</span>,
  };

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Tab Controls */}
      <div className="tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '8px' }}>
        {user.role !== 'teknisi' && (
          <button
            className={`tab-btn ${activeTab === 'pending' ? 'active' : ''}`}
            onClick={() => setActiveTab('pending')}
            style={{
              padding: '12px 20px',
              fontWeight: 600,
              fontSize: '14px',
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'pending' ? '3px solid var(--primary)' : '3px solid transparent',
              color: activeTab === 'pending' ? 'var(--primary)' : 'var(--muted)',
              cursor: 'pointer',
            }}
          >
            {t('⏳ Menunggu Persetujuan')}
          </button>
        )}
        <button
          className={`tab-btn ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
          style={{
            padding: '12px 20px',
            fontWeight: 600,
            fontSize: '14px',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'all' ? '3px solid var(--primary)' : '3px solid transparent',
            color: activeTab === 'all' ? 'var(--primary)' : 'var(--muted)',
            cursor: 'pointer',
          }}
        >
          📋 {user.role === 'teknisi' ? t('Riwayat Saya') : t('Semua Registrasi')}
        </button>
        <button
          className={`tab-btn ${activeTab === 'form' ? 'active' : ''}`}
          onClick={() => setActiveTab('form')}
          style={{
            padding: '12px 20px',
            fontWeight: 600,
            fontSize: '14px',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'form' ? '3px solid var(--primary)' : '3px solid transparent',
            color: activeTab === 'form' ? 'var(--primary)' : 'var(--muted)',
            cursor: 'pointer',
          }}
        >
          {t('✍️ Form Registrasi')}
        </button>
        {can(user, Action.APPROVE_REGISTRATION) && (
          <button
            className={`tab-btn ${activeTab === 'config' ? 'active' : ''}`}
            onClick={() => setActiveTab('config')}
            style={{
              padding: '12px 20px',
              fontWeight: 600,
              fontSize: '14px',
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'config' ? '3px solid var(--primary)' : '3px solid transparent',
              color: activeTab === 'config' ? 'var(--primary)' : 'var(--muted)',
              cursor: 'pointer',
            }}
          >
            {t('⚙️ Alur Persetujuan')}
          </button>
        )}
      </div>

      {/* SEARCH TOOLBAR (Only for pending / all history tabs) */}
      {(activeTab === 'pending' || activeTab === 'all') && (
        <div className="toolbar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="toolbar-search" style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
            <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
            <input
              className="form-input"
              placeholder={t('Cari nama pelanggan, NIK KTP, username PPPoE...')}
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ paddingLeft: '36px', width: '100%' }}
            />
          </div>
          {activeTab === 'all' && (
            <select
              className="form-select"
              style={{ width: '160px' }}
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
            >
              <option value="">{t('Semua Status')}</option>
              <option value="pending">{t('Pending')}</option>
              <option value="approved">{t('Disetujui')}</option>
              <option value="rejected">{t('Ditolak')}</option>
            </select>
          )}
          <button className="btn btn-primary" onClick={() => loadRegistrations()}>{t('🔄 Refresh')}</button>
        </div>
      )}

      {/* TAB CONTENTS */}
      
      {/* 1. TAB: PENDING (Admin / Cashier) */}
      {activeTab === 'pending' && user.role !== 'teknisi' && (
        <div className="card">
          {loading ? (
            <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Memuat data registrasi pending...')}</div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('Pelanggan (KTP)')}</th>
                    <th>{t('WhatsApp / Alamat')}</th>
                    <th>{t('Kredensial PPPoE')}</th>
                    <th>{t('Paket / Router')}</th>
                    <th>{t('Staf Pengaju')}</th>
                    <th>{t('Tanggal Input')}</th>
                    {can(user, Action.APPROVE_REGISTRATION) && <th style={{ width: '180px' }}>{t('Aksi')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {registrations.filter(r => r.status === 'pending').length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted" style={{ padding: '40px' }}>
                        {t('Tidak ada pengajuan registrasi yang sedang menunggu persetujuan.')}
                      </td>
                    </tr>
                  ) : (
                    registrations.filter(r => r.status === 'pending').map(reg => (
                      <tr key={reg.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{reg.nameKtp}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{t('NIK: {idNumber} ({nickname})', { idNumber: reg.idNumber, nickname: reg.nickname })}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{reg.phone}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{reg.address}</div>
                        </td>
                        <td>
                          <code style={{ background: 'rgba(255,255,255,0.06)', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', border: '1px solid var(--border)' }}>
                            {reg.pppoeUser}
                          </code>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{reg.package.name}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{reg.router.name}</div>
                        </td>
                        <td>
                          <div className="text-sm">{reg.submitter.name}</div>
                        </td>
                        <td className="text-xs text-muted">
                          {formatDateTime(reg.createdAt, lang)}
                        </td>
                        {can(user, Action.APPROVE_REGISTRATION) && (
                          <td>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                className="btn btn-success btn-xs"
                                onClick={() => handleApprove(reg)}
                                disabled={actionLoading}
                              >
                                {t('✓ Setujui')}
                              </button>
                              <button
                                className="btn btn-danger btn-xs"
                                onClick={() => setRejectingReg(reg)}
                                disabled={actionLoading}
                              >
                                {t('✗ Tolak')}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 2. TAB: ALL HISTORY */}
      {activeTab === 'all' && (
        <div className="card">
          {loading ? (
            <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Memuat data riwayat registrasi...')}</div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('Pelanggan (KTP)')}</th>
                    <th>{t('WhatsApp / Alamat')}</th>
                    <th>{t('PPPoE User')}</th>
                    <th>{t('Paket / Router')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('Keterangan / Reviewer')}</th>
                    <th>{t('Tanggal Input')}</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted" style={{ padding: '40px' }}>
                        {t('Tidak ada riwayat registrasi yang ditemukan.')}
                      </td>
                    </tr>
                  ) : (
                    registrations.map(reg => (
                      <tr key={reg.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{reg.nameKtp}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{t('NIK: {idNumber} ({nickname})', { idNumber: reg.idNumber, nickname: reg.nickname })}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{reg.phone}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{reg.address}</div>
                        </td>
                        <td>
                          <code style={{ background: 'rgba(255,255,255,0.06)', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', border: '1px solid var(--border)' }}>
                            {reg.pppoeUser}
                          </code>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{reg.package.name}</div>
                          <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{reg.router.name}</div>
                        </td>
                        <td>
                          {statusBadges[reg.status] || t(reg.status)}
                        </td>
                        <td>
                          {reg.status === 'rejected' && (
                            <div className="text-xs text-danger" style={{ fontWeight: 600 }}>{t('Alasan: {rejectionReason}', { rejectionReason: reg.rejectionReason ?? '' })}
                            </div>
                          )}
                          {reg.status === 'approved' && reg.customer && (
                            <div className="text-xs text-success" style={{ fontWeight: 600 }}>{t('Pelanggan Aktif: {name}', { name: reg.customer.name })}
                            </div>
                          )}
                          {reg.reviewer && (
                            <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{t('Reviewer: {name}', { name: reg.reviewer.name })}
                            </div>
                          )}
                          {reg.notes && (
                            <div className="text-xs text-muted" style={{ fontStyle: 'italic', marginTop: '2px' }}>{t('Catatan: {notes}', { notes: reg.notes })}
                            </div>
                          )}
                        </td>
                        <td className="text-xs text-muted">
                          {formatDateTime(reg.createdAt, lang)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. TAB: FORM REGISTRASI */}
      {activeTab === 'form' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '20px', maxWidth: '800px', margin: '0 auto', width: '100%' }}>
          
          <form onSubmit={handleRegisterSubmit} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '24px' }}>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{t('Pendaftaran Pelanggan Baru')}</h3>
            <p className="text-xs text-muted" style={{ marginTop: '-8px' }}>
              {t('Masukkan data calon pelanggan dengan lengkap. NIK dan nama panggilan akan otomatis digabungkan menjadi akun PPPoE modem.')}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nama Sesuai KTP / KK *')}</label>
                <input
                  className="form-input"
                  required
                  placeholder={t('Contoh: Budi Santoso')}
                  value={form.nameKtp}
                  onChange={e => setForm(prev => ({ ...prev, nameKtp: e.target.value }))}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t('Nama Panggilan (Satu Kata, Tanpa Spasi) *')}</label>
                <input
                  className="form-input"
                  required
                  placeholder={t('Contoh: budi')}
                  value={form.nickname}
                  onChange={e => setForm(prev => ({ ...prev, nickname: e.target.value.replace(/\s+/g, '') }))}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Jenis Identitas *')}</label>
                <select
                  className="form-select"
                  value={form.idType}
                  onChange={e => setForm(prev => ({ ...prev, idType: e.target.value }))}
                >
                  <option value="KTP">{t('KTP (NIK)')}</option>
                  <option value="KK">{t('Kartu Keluarga (KK)')}</option>
                  <option value="SIM">{t('SIM')}</option>
                  <option value="Paspor">{t('Paspor')}</option>
                  <option value="Lainnya">{t('Identitas lain')}</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{t('Nomor Identitas')} {ispCountry() === 'ID' && t('(Minimal 12 Karakter) ')}*</label>
                <input
                  className="form-input"
                  required
                  placeholder={ispCountry() === 'ID' ? t('Contoh: 3273010203040005') : t('Nomor identitas resmi')}
                  value={form.idNumber}
                  onChange={e => setForm(prev => ({ ...prev, idNumber: ispCountry() === 'ID' ? e.target.value.replace(/[^0-9]/g, '') : e.target.value }))}
                />
                <span className="text-xs text-muted" style={{ display: 'block', marginTop: '4px' }}>
                  {ispCountry() === 'ID' ? t('Digit ke 5 s/d 12') : t('Angkanya')}{' '}{t('akan diambil untuk PPPoE user:')}{' '}<strong style={{ color: 'var(--primary)' }}>
                    {form.idNumber.length >= minIdLength() ? extractNikDigits(form.idNumber) : t('Menunggu input...')}
                  </strong>
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nomor WhatsApp Pelanggan *')}</label>
                <input
                  className="form-input"
                  required
                  placeholder={t('Contoh: {phoneExample}', { phoneExample: phoneExample() })}
                  value={form.phone}
                  onChange={e => setForm(prev => ({ ...prev, phone: e.target.value.replace(/[^0-9+]/g, '') }))}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t('Alamat Lengkap Pemasangan *')}</label>
                <textarea
                  className="form-input"
                  required
                  rows={2}
                  placeholder={t('Nama jalan, RT/RW, nomor rumah, kelurahan...')}
                  value={form.address}
                  onChange={e => setForm(prev => ({ ...prev, address: e.target.value }))}
                />
              </div>
            </div>

            {/* GPS coordinates & ODP metadata */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Koordinat Lokasi GPS (Garis Lintang & Garis Bujur)')}</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    className="form-input"
                    placeholder={t('Latitude (Contoh: -6.2088)')}
                    value={form.lat}
                    onChange={e => setForm(prev => ({ ...prev, lat: e.target.value }))}
                    style={{ flex: 1 }}
                  />
                  <input
                    className="form-input"
                    placeholder={t('Longitude (Contoh: 106.8456)')}
                    value={form.lng}
                    onChange={e => setForm(prev => ({ ...prev, lng: e.target.value }))}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={handleGetLocation}
                    title={t('Ambil lokasi saat ini')}
                  >
                    {t('📍 Get')}
                  </button>
                </div>
              </div>

              {/* Not every network has ODPs (e.g. media converters straight to the homes). */}
              {odps.length > 0 && (
                <div className="form-group">
                  <label className="form-label">{t('ODP & Port (Opsional)')}</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <select
                      className="form-select"
                      aria-label={t('ODP')}
                      value={form.odpId}
                      onChange={e => setForm(prev => ({ ...prev, odpId: e.target.value, odpPort: '' }))}
                      style={{ flex: 2 }}
                    >
                      <option value="">{t('Tanpa ODP (mis. converter LAN to fiber)')}</option>
                      {odps.map(o => (
                        <option key={o.id} value={o.id}>{t('{name} ({n}/{capacity} terpakai)', { name: o.name, n: o.customers.filter(c => c.odpPort).length, capacity: o.capacity })}</option>
                      ))}
                    </select>
                    <select
                      className="form-select"
                      aria-label={t('Port ODP')}
                      value={form.odpPort}
                      onChange={e => setForm(prev => ({ ...prev, odpPort: e.target.value }))}
                      disabled={!form.odpId}
                      style={{ flex: 1 }}
                    >
                      <option value="">{t('Port…')}</option>
                      {(() => {
                        const odp = odps.find(o => o.id === form.odpId);
                        const used = new Set(odp?.customers.map(c => c.odpPort));
                        return Array.from({ length: odp?.capacity ?? 0 }, (_, k) => k + 1)
                          .filter(n => !used.has(n))
                          .map(n => <option key={n} value={n}>{t('Port {n}', { n })}</option>);
                      })()}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Router & Package Selection */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Pilih Paket Layanan *')}</label>
                <select
                  className="form-select"
                  value={form.packageId}
                  onChange={e => setForm(prev => ({ ...prev, packageId: e.target.value }))}
                  required
                >
                  <option value="" disabled>{t('Pilih paket...')}</option>
                  {packages.map(p => (
                    <option key={p.id} value={p.id}>{p.name} - {p.speed} ({money(p.price)})</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{t('Pilih Router / NAS MikroTik *')}</label>
                <select
                  className="form-select"
                  value={form.routerId}
                  onChange={e => setForm(prev => ({ ...prev, routerId: e.target.value }))}
                  required
                >
                  <option value="" disabled>{t('Pilih router...')}</option>
                  {routers.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Advanced Settings: Billing Config */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Metode Tagihan')}</label>
                <select
                  className="form-select"
                  value={form.billingMode}
                  onChange={e => setForm(prev => ({ ...prev, billingMode: e.target.value }))}
                >
                  <option value="FIXED_DATE">{t('Tanggal Tetap Bulanan')}</option>
                  <option value="MONTHLY">{t('Berdasarkan Tanggal Aktivasi')}</option>
                </select>
              </div>

              {form.billingMode === 'FIXED_DATE' && (
                <div className="form-group">
                  <label className="form-label">{t('Tanggal Tagihan Tetap')}</label>
                  <select
                    className="form-select"
                    value={form.billingDayFixed}
                    onChange={e => setForm(prev => ({ ...prev, billingDayFixed: e.target.value }))}
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map(day => (
                      <option key={day} value={day}>{t('Tanggal {day}', { day })}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">{t('Sistem Pembayaran')}</label>
                <select
                  className="form-select"
                  value={form.paymentType}
                  onChange={e => setForm(prev => ({ ...prev, paymentType: e.target.value }))}
                >
                  <option value="pascabayar">{t('Pascabayar (Bayar di Akhir Bulan)')}</option>
                  <option value="prabayar">{t('Prabayar (Bayar di Awal Bulan)')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('Kode Referral (Opsional)')}</label>
                <input
                  className="form-input"
                  placeholder={t('Contoh: REF-XXXX-YYYY')}
                  value={form.referralCode}
                  onChange={e => setForm(prev => ({ ...prev, referralCode: e.target.value.trim().toUpperCase() }))}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t('Catatan Tambahan (Opsional)')}</label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder={t('Catatan pengerjaan, sisa kabel, kendala lapangan...')}
                  value={form.notes}
                  onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                />
              </div>
            </div>

            {/* ACCOUNT PREVIEW CARD */}
            <div style={{
              background: 'rgba(99, 102, 241, 0.06)',
              border: '1px dashed var(--primary)',
              borderRadius: '8px',
              padding: '16px',
              marginTop: '8px'
            }}>
              <h4 style={{ margin: 0, fontSize: '13px', color: 'var(--primary)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
                {t('🔑 Pratinjau Otomatis Akun PPPoE & Router')}
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                <div>{t('Username PPPoE:')}{' '}<code style={{ color: 'var(--foreground)', fontWeight: 'bold' }}>{pppoePreviewUser}</code></div>
                <div>{t('Password PPPoE: dibuat acak oleh sistem, dan dikirim ke WhatsApp pelanggan setelah pendaftaran disetujui.')}</div>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ padding: '12px 20px', width: '100%', marginTop: '8px' }}
              disabled={actionLoading}
            >
              {actionLoading ? t('Memproses Registrasi...') : t('Kirim Pendaftaran Pelanggan')}
            </button>
          </form>
        </div>
      )}

      {/* 4. TAB: CONFIG (Admin Settings Toggle) */}
      {activeTab === 'config' && can(user, Action.MANAGE_SETTINGS) && (
        <div style={{ maxWidth: '600px', margin: '0 auto', width: '100%' }}>
          <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{t('Konfigurasi Alur Registrasi')}</h3>
            <p className="text-xs text-muted" style={{ marginTop: '-12px' }}>
              {t('Atur bagaimana pendaftaran pelanggan baru yang diinput oleh teknisi lapangan diproses oleh sistem.')}
            </p>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <input
                type="checkbox"
                id="requireApproval"
                checked={requireApproval}
                onChange={e => setRequireApproval(e.target.checked)}
                style={{ width: '20px', height: '20px', cursor: 'pointer', marginTop: '2px' }}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="requireApproval" style={{ fontWeight: 700, cursor: 'pointer' }}>
                  {t('Wajibkan Persetujuan Admin (Manual Approval)')}
                </label>
                <span className="text-xs text-muted">
                  {t('Jika dicentang, setiap pendaftaran dari teknisi lapangan akan masuk ke tab "Menunggu Persetujuan". Jika dinonaktifkan (Auto-Approve), pelanggan akan langsung diaktifkan di MikroTik dan terbit invoice otomatis.')}
                </span>
              </div>
            </div>

            <button
              className="btn btn-primary"
              onClick={handleSaveConfig}
              disabled={configSaving}
              style={{ marginTop: '8px' }}
            >
              {configSaving ? t('Menyimpan...') : t('Simpan Pengaturan')}
            </button>
          </div>
        </div>
      )}

      {/* MODAL: REJECTION REASON */}
      {rejectingReg && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000
        }}>
          <div className="modal card" style={{ width: '100%', maxWidth: '480px', padding: '24px' }}>
            <h3 style={{ margin: 0, marginBottom: '12px', fontSize: '18px' }}>{t('Tolak Pendaftaran Pelanggan')}</h3>
            <p className="text-sm text-muted" style={{ marginBottom: '16px' }}>
              {t('Berikan alasan penolakan pendaftaran pelanggan')}{' '}<strong>{rejectingReg.nameKtp}</strong>{t('. Alasan ini akan tercatat di riwayat.')}
            </p>

            <div className="form-group" style={{ marginBottom: '20px' }}>
              <label className="form-label">{t('Alasan Penolakan *')}</label>
              <textarea
                className="form-input"
                required
                rows={3}
                placeholder={t('Contoh: Port ODP penuh / Lokasi di luar jangkauan kabel')}
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button className="btn btn-ghost" onClick={() => { setRejectingReg(null); setRejectionReason(''); }}>{t('Batal')}</button>
              <button className="btn btn-danger" onClick={handleRejectSubmit} disabled={actionLoading}>
                {actionLoading ? t('Memproses...') : t('Tolak Registrasi')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: APPROVED SUCCESS RECEIPT */}
      {approvedResult && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.7)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000
        }}>
          <div className="modal card animate-in" style={{ width: '100%', maxWidth: '560px', padding: '24px', position: 'relative' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <div style={{ fontSize: '48px', color: 'var(--success)' }}>{approvedResult.routerProvisioned ? '🎉' : '⚠️'}</div>
              <h3 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{approvedResult.routerProvisioned ? t('Pendaftaran Pelanggan Aktif!') : t('Pendaftaran Disetujui')}</h3>
              <p className="text-sm text-muted text-center">
                {approvedResult.routerProvisioned
                  ? t('Data telah disinkronkan ke router MikroTik dan tagihan invoice perdana berhasil diterbitkan.')
                  : t('Tagihan perdana sudah terbit, tetapi router belum menerima akun PPPoE-nya, jadi pelanggan belum bisa tersambung. Pengirimannya diulang otomatis.')}
              </p>
            </div>

            {/* PPPoE Credentials Details */}
            <div style={{ background: 'var(--bg-card-hover)', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', marginBottom: '16px' }}>
              <h4 style={{ margin: 0, fontSize: '14px', marginBottom: '12px', fontWeight: 700 }}>{t('🔐 Kredensial PPPoE Modem')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <span className="text-xs text-muted">{t('Username PPPoE')}</span>
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>`{approvedResult.registration.pppoeUser}`</div>
                </div>
                <div>
                  <span className="text-xs text-muted">{t('Password PPPoE')}</span>
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>`{approvedResult.registration.pppoePass}`</div>
                </div>
              </div>
            </div>

            {/* First Bill Info */}
            <div style={{ background: 'var(--bg-card-hover)', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', marginBottom: '20px' }}>
              <h4 style={{ margin: 0, fontSize: '14px', marginBottom: '12px', fontWeight: 700 }}>{t('💵 Invoice Pertama Pelanggan')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <span className="text-xs text-muted">{t('Total Tagihan (Prorata)')}</span>
                  <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--success)' }}>
                    {money(approvedResult.invoice.totalAmount)}
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted">{t('Batas Tanggal Jatuh Tempo')}</span>
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>
                    {date(approvedResult.invoice.dueDate, {})}
                  </div>
                </div>
              </div>
              {approvedResult.invoice.prorataNote && (
                <div className="text-xs text-muted" style={{ fontStyle: 'italic', marginTop: '8px', borderTop: '1px solid var(--border)', paddingTop: '6px' }}>{t('Catatan: {prorataNote}', { prorataNote: t(approvedResult.invoice.prorataNote) })}
                </div>
              )}
            </div>

            {/* WA Message Copy Preview */}
            <div className="form-group" style={{ marginBottom: '24px' }}>
              <label className="form-label">{t('Teks Aktivasi WhatsApp{Pelanggan}', { Pelanggan: approvedResult.routerProvisioned ? t(' (Dikirim ke Pelanggan)') : '' })}</label>
              <div className="text-xs text-muted" style={{ fontStyle: 'italic', marginBottom: '8px' }}>
                {approvedResult.routerProvisioned
                  ? t('Sistem telah otomatis menjadwalkan notifikasi ini ke nomor WhatsApp pelanggan.')
                  : t('Belum dikirim ke pelanggan. Kirim teks ini setelah akunnya masuk ke router.')}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => handleCopyReceipt()}>
                {t('📋 Salin Teks')}
              </button>
              <button className="btn btn-primary" onClick={() => setApprovedResult(null)}>
                {t('Selesai')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
