'use client';
import { translate, type Language } from '@/lib/i18n';
import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useRef, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatDate, getUser } from '@/lib/api';
import { Action, can } from '@/lib/permissions';
import { errorMessage } from '@/lib/errors';

interface Staff {
  id: string;
  name: string;
  username: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  totpEnabled?: boolean;
  phone?: string | null;
  telegramChatId?: string | null;
}

interface Attendance {
  id: string;
  type: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  createdAt: string;
  staff: { name: string; role: string };
}

interface Job {
  id: string;
  title: string;
  description: string | null;
  type: string;
  status: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  notes: string | null;
  photoUrl: string | null;
  completedAt: string | null;
  createdAt: string;
  staff: { id: string; name: string };
}

/** "Koordinat (lat, lng)" of a GPS reading. */
const coordinates = ({ lat, lng }: { lat: number; lng: number }, lang: Language) =>
  translate('Koordinat ({lat}, {lng})', lang, { lat: lat.toFixed(5), lng: lng.toFixed(5) });

const PHONE_EXAMPLE = '0812…';
const CHAT_ID_EXAMPLE = '123456789';

export default function StaffPage() {
  const { t, lang, ispLanguage, date } = useLanguage();
  const [activeTab, setActiveTab] = useState<'karyawan' | 'absensi' | 'tugas'>('karyawan');
  const [loading, setLoading] = useState(true);

  // Data lists
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [attendanceDay, setAttendanceDay] = useState(''); // '' = today
  const [attendanceList, setAttendanceList] = useState<Attendance[]>([]);
  const [jobList, setJobList] = useState<Job[]>([]);

  // Employee CRUD form state
  const [staffForm, setStaffForm] = useState({
    action: 'create',
    id: '',
    name: '',
    username: '',
    password: '',
    role: 'teknisi',
    isActive: true,
    phone: '',
    telegramChatId: '',
  });
  const [staffActionLoading, setStaffActionLoading] = useState(false);

  // Geolocation states
  const [gpsLocation, setGpsLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsAddress, setGpsAddress] = useState('Mengambil lokasi GPS...');
  const [gpsLoading, setGpsLoading] = useState(false);

  // Job creation form state
  const [jobForm, setJobForm] = useState({
    action: 'create',
    id: '',
    staffId: '',
    title: '',
    description: '',
    type: 'install',
    lat: '',
    lng: '',
    address: '',
  });
  const [jobActionLoading, setJobActionLoading] = useState(false);

  // Technician complete job modal
  const [completionModalJob, setCompletionModalJob] = useState<Job | null>(null);
  const [closingNotes, setClosingNotes] = useState('');

  // What this role may do decides which tabs and forms are shown (and requested).
  const [viewer, setViewer] = useState<ReturnType<typeof getUser>>(null);
  const canViewStaff = can(viewer, Action.VIEW_STAFF);
  const canManageStaff = can(viewer, Action.MANAGE_STAFF);
  const canViewJobs = can(viewer, Action.VIEW_JOBS);
  const canManageJobs = can(viewer, Action.MANAGE_JOBS);

  const loadData = async () => {
    setLoading(true);
    try {
      const me = getUser();
      const [resStaff, resAtt, resJobs] = await Promise.all([
        can(me, Action.VIEW_STAFF) ? apiFetch('/api/staff') : null,
        apiFetch(`/api/attendance?date=${latestDay.current}`),
        can(me, Action.VIEW_JOBS) ? apiFetch('/api/jobs') : null,
      ]);

      if (resStaff?.ok) {
        const data = await resStaff.json();
        setStaffList(data.staff || []);
      }
      if (resAtt.ok) {
        const data = await resAtt.json();
        setAttendanceList(data.attendances || []);
      }
      if (resJobs?.ok) {
        const data = await resJobs.json();
        setJobList(data.jobs || []);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const latestDay = useRef('');
  const showAttendanceOf = async (day: string) => {
    setAttendanceDay(day);
    latestDay.current = day;
    setAttendanceList([]); // never another day's records under this date
    try {
      const res = await apiFetch(`/api/attendance?date=${day}`);
      if (res.ok && latestDay.current === day) setAttendanceList((await res.json()).attendances || []);
    } catch (error) {
      console.error(error);
    }
  };

  const getBrowserLocation = () => {
    if (!navigator.geolocation) {
      setGpsAddress('Geolocation tidak didukung oleh browser Anda.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setGpsLocation({ lat: latitude, lng: longitude });
        setGpsAddress(''); // shown and saved from the coordinates
        setGpsLoading(false);
        // Pre-fill job coords too
        setJobForm(prev => ({ ...prev, lat: latitude.toString(), lng: longitude.toString() }));
      },
      () => {
        // Never substitute a fixed location: attendance would be recorded at a
        // place the staff member is not. It is saved without coordinates.
        setGpsAddress('Lokasi tidak tersedia (izin GPS ditolak atau tidak ada sinyal). Absensi dicatat tanpa koordinat.');
        setGpsLocation(null);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffActionLoading(true);
    try {
      const res = await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify(staffForm),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        setStaffForm({ action: 'create', id: '', name: '', username: '', password: '', role: 'teknisi', isActive: true, phone: '', telegramChatId: '' });
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setStaffActionLoading(false);
    }
  };

  const handleStaffEditClick = (staff: Staff) => {
    setStaffForm({
      action: 'update',
      id: staff.id,
      name: staff.name,
      username: staff.username,
      password: '',
      role: staff.role,
      isActive: staff.isActive,
      phone: staff.phone ?? '',
      telegramChatId: staff.telegramChatId ?? '',
    });
  };

  const handleTotpReset = async (staff: Staff) => {
    if (!confirm(t('Reset 2FA untuk {name}? Gunakan hanya bila ponsel/aplikasi authenticator-nya hilang. Sesi akun tersebut akan diakhiri.', { name: staff.name }))) return;
    try {
      const res = await apiFetch('/api/staff', { method: 'POST', body: JSON.stringify({ action: 'reset_totp', id: staff.id }) });
      const data = await res.json();
      alert(res.ok ? t(data.message) : t('Gagal: {error}', { error: t(data.error || '') }));
      if (res.ok) await loadData();
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleStaffDelete = async (id: string) => {
    if (!confirm(t('Apakah Anda yakin ingin menghapus karyawan ini?'))) return;
    try {
      const res = await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleAttendance = async (type: 'in' | 'out') => {
    try {
      const res = await apiFetch('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({
          type,
          lat: gpsLocation?.lat,
          lng: gpsLocation?.lng,
          address: gpsLocation ? coordinates(gpsLocation, ispLanguage) : null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJobActionLoading(true);
    try {
      const res = await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify(jobForm),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        setJobForm({ action: 'create', id: '', staffId: '', title: '', description: '', type: 'install', lat: '', lng: '', address: '' });
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setJobActionLoading(false);
    }
  };

  const handleJobCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completionModalJob) return;
    try {
      const res = await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          action: 'update_status',
          id: completionModalJob.id,
          status: 'completed',
          notes: closingNotes,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        setCompletionModalJob(null);
        setClosingNotes('');
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleJobStatusChange = async (id: string, newStatus: string) => {
    try {
      const res = await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          action: 'update_status',
          id,
          status: newStatus,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleJobDelete = async (id: string) => {
    if (!confirm(t('Apakah Anda yakin ingin menghapus tugas ini?'))) return;
    try {
      const res = await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Error: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const formatRole = (role: string) => {
    const map: Record<string, string> = {
      owner: '👑 Pemilik',
      noc: '🖥️ NOC',
      admin: '🛡️ Administrator',
      kasir: '💵 Kasir Keuangan',
      teknisi: '🔧 Teknisi Lapangan',
      kolektor: '🛵 Kolektor',
    };
    return t(map[role] || role);
  };

  // Stats calculation
  const totalTechnicians = staffList.filter(s => s.role === 'teknisi').length;
  const activeJobsCount = jobList.filter(j => ['pending', 'in_progress'].includes(j.status)).length;
  const completedJobsCount = jobList.filter(j => j.status === 'completed').length;

  const loadOnMount = useEffectEvent(() => {
    const me = getUser();
    setViewer(me);
    if (!can(me, Action.VIEW_STAFF)) setActiveTab('absensi');
    loadData();
    // Attempt capturing baseline GPS coords
    getBrowserLocation();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Header & Page Title */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--foreground)' }}>{t('👥 Karyawan & Penugasan Lapangan')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            {t('Kelola data staf ISP, absensi koordinat GPS presisi, serta pembagian Work Order penugasan teknisi lapangan.')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-ghost" onClick={loadData} disabled={loading}>{t('🔄 Segarkan')}</button>
        </div>
      </div>

      {/* Metrics Row (Google Stitch Premium Style) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '20px' }}>
        {canViewStaff && (
          <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--primary)' }}>
            <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.15)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>👷</div>
            <div>
              <div className="text-xs text-muted">{t('Teknisi Jaringan Aktif')}</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{t('{totalTechnicians} Orang', { totalTechnicians })}</div>
            </div>
          </div>
        )}

        {canViewJobs && (
          <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--warning)' }}>
            <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--warning)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📋</div>
            <div>
              <div className="text-xs text-muted">{t('Tugas Dalam Pengerjaan')}</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{t('{activeJobsCount} Antrean', { activeJobsCount })}</div>
            </div>
          </div>
        )}

        {canViewJobs && (
          <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--success)' }}>
            <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>✓</div>
            <div>
              <div className="text-xs text-muted">{t('Tugas Selesai Terpasang')}</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{t('{completedJobsCount} Pekerjaan', { completedJobsCount })}</div>
            </div>
          </div>
        )}
      </div>

      {/* Tabs Menu */}
      <div className="tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '8px', paddingBottom: '2px' }}>
        {canViewStaff && (
          <button className={`tab-btn ${activeTab === 'karyawan' ? 'active' : ''}`} onClick={() => setActiveTab('karyawan')}>{t('👥 Struktur & Hak Staf ({n})', { n: staffList.length })}</button>
        )}
        <button className={`tab-btn ${activeTab === 'absensi' ? 'active' : ''}`} onClick={() => setActiveTab('absensi')}>
          {t('📍 Absensi GPS Real-time')}
        </button>
        {canViewJobs && (
          <button className={`tab-btn ${activeTab === 'tugas' ? 'active' : ''}`} onClick={() => setActiveTab('tugas')}>{t('🛠️ Work Order Tugas Teknisi ({n})', { n: jobList.length })}</button>
        )}
      </div>

      {/* TAB 1: Karyawan CRUD */}
      {activeTab === 'karyawan' && canViewStaff && (
        <div style={{ display: 'grid', gridTemplateColumns: canManageStaff ? '4fr 8fr' : '1fr', gap: '24px' }}>
          {canManageStaff && (
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>
              {staffForm.action === 'create' ? t('➕ Tambah Staf Baru') : t('📝 Ubah Data Staf')}
            </h3>
            <form onSubmit={handleStaffSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nama Lengkap *')}</label>
                <input className="form-input" placeholder={t('misal: Anton Wijaya')} value={staffForm.name} onChange={e => setStaffForm({ ...staffForm, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Username Login *')}</label>
                <input className="form-input" placeholder={t('misal: anton_noc')} value={staffForm.username} onChange={e => setStaffForm({ ...staffForm, username: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Password *')}</label>
                <input className="form-input" type="password" placeholder={staffForm.action === 'create' ? t('Password login staf...') : t('Kosongkan jika sandi tidak diubah')} value={staffForm.password} onChange={e => setStaffForm({ ...staffForm, password: e.target.value })} required={staffForm.action === 'create'} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Peran Hak Akses (Role) *')}</label>
                <select className="form-select" value={staffForm.role} onChange={e => setStaffForm({ ...staffForm, role: e.target.value })}>
                  {staffForm.role === 'owner' && <option value="owner">{t('👑 Pemilik')}</option>}
                  <option value="admin">{t('🛡️ Administrator (Akses Penuh)')}</option>
                  <option value="noc">{t('🖥️ NOC (Jaringan & Tiket)')}</option>
                  <option value="kasir">{t('💵 Kasir Keuangan')}</option>
                  <option value="teknisi">{t('🔧 Teknisi Jaringan Lapangan')}</option>
                  <option value="kolektor">{t('🛵 Kolektor (tagih di lapangan)')}</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="staff-phone">{t('Nomor WhatsApp (opsional)')}</label>
                <input id="staff-phone" className="form-input" inputMode="tel" placeholder={PHONE_EXAMPLE} value={staffForm.phone} onChange={e => setStaffForm({ ...staffForm, phone: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="staff-telegram">{t('ID chat Telegram (opsional)')}</label>
                <input id="staff-telegram" className="form-input" placeholder={CHAT_ID_EXAMPLE} value={staffForm.telegramChatId} onChange={e => setStaffForm({ ...staffForm, telegramChatId: e.target.value })} />
                <p className="text-xs text-muted">{t('Dipakai untuk memberi tahu tiket yang ditugaskan kepadanya.')}</p>
              </div>
              <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={staffForm.isActive} onChange={e => setStaffForm({ ...staffForm, isActive: e.target.checked })} id="staff-active-check" style={{ cursor: 'pointer' }} />
                <label htmlFor="staff-active-check" style={{ fontSize: '13px', cursor: 'pointer' }}>{t('Status Karyawan Aktif')}</label>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                {staffForm.action === 'update' && (
                  <button className="btn btn-ghost" type="button" onClick={() => setStaffForm({ action: 'create', id: '', name: '', username: '', password: '', role: 'teknisi', isActive: true, phone: '', telegramChatId: '' })}>{t('Batal')}</button>
                )}
                <button className="btn btn-primary" type="submit" disabled={staffActionLoading} style={{ flex: 1 }}>
                  {staffActionLoading ? t('Memproses...') : t('✓ Simpan Data')}
                </button>
              </div>
            </form>
          </div>
          )}

          {/* Staff List */}
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>{t('👥 Struktur Karyawan Light.Bill')}</h3>
            <div className="table-container">
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>{t('Nama Karyawan')}</th>
                    <th>{t('Username')}</th>
                    <th>{t('Peran (Role)')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('2FA')}</th>
                    <th style={{ textAlign: 'right' }}>{t('Aksi')}</th>
                  </tr>
                </thead>
                <tbody>
                  {staffList.map(staff => (
                    <tr key={staff.id}>
                      <td style={{ fontWeight: 'bold', color: 'var(--foreground)' }}>👤 {staff.name}</td>
                      <td><code>{staff.username}</code></td>
                      <td><span className={`badge ${staff.role === 'admin' ? 'badge-pppoe' : staff.role === 'kasir' ? 'badge-info' : 'badge-draft'}`}>{formatRole(staff.role)}</span></td>
                      <td>
                        <span className={`badge ${staff.isActive ? 'badge-active' : 'badge-draft'}`}>
                          {staff.isActive ? t('Aktif') : t('Nonaktif')}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${staff.totpEnabled ? 'badge-active' : 'badge-draft'}`}>{staff.totpEnabled ? t('Aktif') : '—'}</span>
                      </td>
                      <td style={{ textAlign: 'right', display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                        {canManageStaff && staff.totpEnabled && staff.id !== getUser()?.id && (
                          <button className="btn btn-ghost btn-sm" title={t('Reset 2FA (ponsel hilang)')} aria-label={t('Reset 2FA {name}', { name: staff.name })} onClick={() => handleTotpReset(staff)}>🔐</button>
                        )}
                        {canManageStaff && (
                          <>
                            <button className="btn btn-ghost btn-sm" onClick={() => handleStaffEditClick(staff)}>✏️</button>
                            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--error)' }} onClick={() => handleStaffDelete(staff.id)}>✕</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GPS Attendance Tracker */}
      {activeTab === 'absensi' && (
        <div style={{ display: 'grid', gridTemplateColumns: '5fr 7fr', gap: '24px' }}>
          
          {/* Absen Form / Live GPS Card */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t('📍 Mesin Absensi GPS')}</h3>
            <p className="text-xs text-muted" style={{ margin: 0 }}>
              {t('Sistem akan memvalidasi koordinat lokasi Anda menggunakan sensor GPS bawaan perangkat. Pastikan izin akses lokasi telah aktif.')}
            </p>

            {/* GPS Widget */}
            <div className="card" style={{ background: 'var(--glass-bg)', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', border: '1px solid var(--primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>{t('Satelit GPS / Geolocation')}</span>
                <button className="btn btn-ghost btn-sm" onClick={getBrowserLocation} disabled={gpsLoading}>
                  {gpsLoading ? t('🔄 Mencari...') : t('🔄 Perbarui Lokasi')}
                </button>
              </div>

              <div>
                <div className="text-sm font-bold" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>📍</span> {gpsLocation ? coordinates(gpsLocation, lang) : t(gpsAddress)}
                </div>
                {gpsLocation && (
                  <div className="text-xs text-muted" style={{ marginTop: '4px' }}>
                    {t('Latitude:')}{' '}<code>{gpsLocation.lat.toFixed(6)}</code>{' '}{t('| Longitude:')}{' '}<code>{gpsLocation.lng.toFixed(6)}</code>
                  </div>
                )}
              </div>
            </div>

            {/* Attendance Buttons */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '16px', marginTop: '10px' }}>
              <button className="btn btn-success" onClick={() => handleAttendance('in')} style={{ padding: '16px', fontSize: '15px', fontWeight: 'bold' }}>
                {t('🌅 Absen Masuk Kerja')}
              </button>
              <button className="btn btn-primary" onClick={() => handleAttendance('out')} style={{ padding: '16px', fontSize: '15px', fontWeight: 'bold' }}>
                {t('🌇 Absen Pulang Kerja')}
              </button>
            </div>
          </div>

          {/* Attendance History List */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800 }}>{t('📋 Riwayat Absensi {Ini}', { Ini: attendanceDay ? formatDate(`${attendanceDay}T12:00:00`) : t('Hari Ini') })}</h3>
              <input type="date" className="form-input" aria-label={t('Tanggal absensi')} style={{ width: 'auto' }} value={attendanceDay} onChange={e => showAttendanceOf(e.target.value)} />
            </div>
            {attendanceList.length === 0 ? (
              <div className="text-center text-muted" style={{ padding: '60px 0' }}>{t('Belum ada aktivitas absensi tercatat {ini}.', { ini: attendanceDay ? t('pada tanggal ini') : t('hari ini') })}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '350px', overflowY: 'auto', paddingRight: '4px' }}>
                {attendanceList.map(att => (
                  <div key={att.id} className="card" style={{ padding: '12px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <span style={{ fontWeight: 'bold' }}>👤 {att.staff.name}</span>
                        <span className="text-xs text-muted" style={{ marginLeft: '8px' }}>({formatRole(att.staff.role)})</span>
                      </div>
                      <span className={`badge ${att.type === 'in' ? 'badge-active' : 'badge-draft'}`}>
                        {att.type === 'in' ? t('🌅 MASUK') : t('🌇 PULANG')}
                      </span>
                    </div>
                    {att.address && (
                      <div className="text-xs text-muted" style={{ marginTop: '6px' }}>
                        📍 {att.address}
                      </div>
                    )}
                    <div className="text-xs text-muted" style={{ marginTop: '2px', textAlign: 'right' }}>
                      🕒 {date(att.createdAt, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Work Order Tugas Teknisi */}
      {activeTab === 'tugas' && canViewJobs && (
        <div style={{ display: 'grid', gridTemplateColumns: canManageJobs ? '4fr 8fr' : '1fr', gap: '24px' }}>
          
          {canManageJobs && (
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>{t('➕ Terbitkan Work Order (Tugas Baru)')}</h3>
            <form onSubmit={handleJobSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Teknisi Lapangan Penerima *')}</label>
                <select className="form-select" value={jobForm.staffId} onChange={e => setJobForm({ ...jobForm, staffId: e.target.value })} required>
                  <option value="">{t('-- Pilih Teknisi Lapangan --')}</option>
                  {staffList.filter(s => s.role === 'teknisi' && s.isActive).map(t => (
                    <option key={t.id} value={t.id}>🔧 {t.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{t('Judul Pekerjaan *')}</label>
                <input className="form-input" placeholder={t('misal: Pemasangan Baru - Bpk. Slamet')} value={jobForm.title} onChange={e => setJobForm({ ...jobForm, title: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Tipe Pekerjaan *')}</label>
                <select className="form-select" value={jobForm.type} onChange={e => setJobForm({ ...jobForm, type: e.target.value })}>
                  <option value="install">{t('➕ Pemasangan Baru (Installation)')}</option>
                  <option value="repair">{t('⚠️ Perbaikan Kerusakan (Troubleshooting)')}</option>
                  <option value="maintenance">{t('⚙️ Pemeliharaan Jaringan (Maintenance)')}</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{t('Target Lokasi / Alamat Lengkap *')}</label>
                <textarea className="form-input" rows={2} placeholder={t('Masukkan alamat target pelanggan/gangguan...')} value={jobForm.address} onChange={e => setJobForm({ ...jobForm, address: e.target.value })} required />
              </div>
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Latitude GPS')}</label>
                  <input className="form-input" placeholder={'-8.12345'} value={jobForm.lat} onChange={e => setJobForm({ ...jobForm, lat: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Longitude GPS')}</label>
                  <input className="form-input" placeholder={'113.67890'} value={jobForm.lng} onChange={e => setJobForm({ ...jobForm, lng: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">{t('Deskripsi / Detail Pekerjaan')}</label>
                <textarea className="form-input" rows={2} placeholder={t('Masukkan instruksi khusus atau rincian redaman ODP...')} value={jobForm.description} onChange={e => setJobForm({ ...jobForm, description: e.target.value })} />
              </div>
              <button className="btn btn-primary" type="submit" disabled={jobActionLoading}>
                {jobActionLoading ? t('Menerbitkan...') : t('✓ Kirim Work Order')}
              </button>
            </form>
          </div>
          )}

          {/* Jobs List (Work Orders Queue) */}
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>{t('📋 Antrean Pekerjaan Teknisi')}</h3>
            {jobList.length === 0 ? (
              <div className="text-center text-muted" style={{ padding: '60px 0' }}>{t('Belum ada Work Order terdaftar. {kiri}', { kiri: canManageJobs ? t('Terbitkan tugas lewat form sebelah kiri.') : '' })}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' }}>
                {jobList.map(job => (
                  <div key={job.id} className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 'bold' }}>
                          {job.type === 'install' ? '➕' : job.type === 'repair' ? '⚠️' : '⚙️'} {job.title}
                        </h4>
                        <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
                          <span className="text-xs text-muted">{t('Teknisi:')}{' '}<strong>🔧 {job.staff.name}</strong></span>
                          <span className="text-xs text-muted">{t('Tanggal: {zoned}', { zoned: date(job.createdAt) })}</span>
                        </div>
                      </div>
                      <div>
                        <span className={`badge ${job.status === 'completed' ? 'badge-active' : job.status === 'in_progress' ? 'badge-info' : 'badge-draft'}`}>
                          {job.status === 'completed' ? t('✓ SELESAI') : job.status === 'in_progress' ? t('⚡ SEDANG DIKERJAKAN') : t('🕒 ANTRIAN')}
                        </span>
                      </div>
                    </div>

                    {job.address && (
                      <div className="text-xs" style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '8px', borderRadius: '4px' }}>
                        <strong>{t('📍 Lokasi:')}</strong> {job.address}
                        {job.lat && job.lng && (
                          <span style={{ display: 'block', marginTop: '2px', color: 'var(--text-muted)' }}>
                            {t('Koordinat:')}{' '}<code>{job.lat}, {job.lng}</code>
                          </span>
                        )}
                      </div>
                    )}

                    {job.description && (
                      <p className="text-xs text-muted" style={{ margin: 0, lineHeight: '1.5' }}>
                        📝 {job.description}
                      </p>
                    )}

                    {job.status === 'completed' && (
                      <div className="text-xs" style={{ background: 'rgba(16, 185, 129, 0.08)', borderLeft: '3px solid var(--success)', padding: '10px', borderRadius: '4px' }}>
                        <div style={{ fontWeight: 'bold', color: 'var(--success)' }}>{t('✓ Hasil Pengerjaan Lapangan:')}</div>
                        <p style={{ margin: '4px 0 0 0' }}>{job.notes || '-'}</p>
                      </div>
                    )}

                    {/* Action buttons based on status */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {job.status === 'pending' && (
                          <button className="btn btn-info btn-sm" onClick={() => handleJobStatusChange(job.id, 'in_progress')}>
                            {t('⚡ Kerjakan Tugas')}
                          </button>
                        )}
                        {job.status === 'in_progress' && (
                          <button className="btn btn-success btn-sm" onClick={() => { setClosingNotes(''); setCompletionModalJob(job); }}>
                            {t('✓ Tandai Selesai')}
                          </button>
                        )}
                      </div>
                      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--error)' }} onClick={() => handleJobDelete(job.id)}>{t('✕ Hapus')}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Technician Job Completion Closing Notes */}
      {completionModalJob && (
        <div className="modal-overlay" onClick={() => setCompletionModalJob(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px' }}>
            <div className="modal-header">
              <h3>{t('✓ Laporan Penyelesaian Tugas')}</h3>
              <button className="modal-close" onClick={() => setCompletionModalJob(null)}>✕</button>
            </div>
            <form onSubmit={handleJobCompleteSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p className="text-sm text-muted">
                  {t('Tuliskan rincian hasil pengerjaan di lokasi (misal: modem terpasang, redaman red dbm, dll.).')}
                </p>
                <div className="form-group">
                  <label className="form-label">{t('Tugas Lapangan')}</label>
                  <input className="form-input" value={completionModalJob.title} disabled style={{ background: 'var(--border)' }} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Catatan Hasil Kerja Lapangan *')}</label>
                  <textarea className="form-input" rows={3} placeholder={t('misal: ONT terpasang lancar, redaman kabel ODP ke rumah 18.5 dBm. Internet lancar 10M.')} value={closingNotes} onChange={e => setClosingNotes(e.target.value)} required />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setCompletionModalJob(null)}>{t('Batal')}</button>
                <button className="btn btn-success" type="submit">
                  {t('✓ Simpan & Tandai Selesai')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
