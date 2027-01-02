'use client';

import { useLanguage } from '@/components/LanguageProvider';
import MoneyInput from '@/components/MoneyInput';
import { money, moneySymbol } from '@/lib/isp-money';
import type { StoredUser } from '@/lib/use-stored-user';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, getUser, hasSession } from '@/lib/api';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import { errorMessage } from '@/lib/errors';
import FormError from '@/components/FormError';
import { Action, can } from '@/lib/permissions';
import { periodOf } from '@/lib/time';
import { ispDate } from '@/lib/isp-zone';

interface PayrollProfile {
  id: string;
  baseSalary: number;
  dailyAllowance: number;
  ticketIncentive: number;
  installIncentive: number;
}

interface StaffMember {
  id: string;
  name: string;
  username: string;
  role: string;
  avatar?: string;
  payrollProfile?: PayrollProfile | null;
}

interface PayrollRecord {
  id: string;
  staffId: string;
  period: string;
  baseSalary: number;
  totalAllowance: number;
  totalIncentive: number;
  totalDeduction: number;
  netSalary: number;
  status: 'DRAFT' | 'PAID';
  createdAt: string;
  staff: {
    name: string;
    role: string;
    avatar?: string;
  };
}

interface IncentiveLog {
  id: string;
  type: 'TICKET_RESOLVED' | 'INSTALLATION_DONE' | 'COLLECTION';
  amount: number;
  referenceId: string;
  createdAt: string;
}

export default function PayrollPage() {
  const { t, date } = useLanguage();
  const [user, setUser] = useState<StoredUser | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Settings Tab states (Admin)
  const [hrSettings, setHrSettings] = useState({
    payrollTicketSlaHours: 24,
    payrollAttendanceMode: 'IN_ONLY',
    payrollTaxDeduction: 'NONE'
  });
  
  // Profiles states (Admin)
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [editingProfile, setEditingProfile] = useState<StaffMember | null>(null);
  const [profileForm, setProfileForm] = useState({
    baseSalary: 0,
    dailyAllowance: 0,
    ticketIncentive: 0,
    installIncentive: 0
  });

  // Payroll calculation run states
  const [selectedPeriod, setSelectedPeriod] = useState(() => periodOf(ispDate()));
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [generating, setGenerating] = useState(false);
  const [activeTab, setActiveTab] = useState<'run' | 'profiles' | 'settings'>('run');

  // Technician Portal States
  const [myPayroll, setMyPayroll] = useState<PayrollRecord | null>(null);
  const [myIncentives, setMyIncentives] = useState<IncentiveLog[]>([]);

  // Editing deduction state (Admin)
  const [editingDeductionPayroll, setEditingDeductionPayroll] = useState<PayrollRecord | null>(null);
  const [deductionAmount, setDeductionAmount] = useState(0);

  // Only the newest request may fill the page: another month may be selected by now.
  const latestLoad = useRef(0);
  const [loadError, setLoadError] = useState('');

  const loadAllData = async () => {
    const load = ++latestLoad.current;
    const outdated = () => load !== latestLoad.current;
    setLoading(true);
    if (!hasSession()) return;
    let failed = false;

    try {
      if (can(user, Action.MANAGE_PAYROLL)) {
        // Load Settings
        const settingsRes = await apiFetch('/api/hr/settings', {
          credentials: 'same-origin'
        });
        if (settingsRes.ok) {
          const settingsData = await settingsRes.json();
          setHrSettings(settingsData);
        }

        // Load Profiles
        const profilesRes = await apiFetch('/api/hr/payroll-profiles', {
          credentials: 'same-origin'
        });
        if (profilesRes.ok) {
          const profilesData = await profilesRes.json();
          setStaffList(profilesData);
        }

        // Load Payrolls
        const payrollsRes = await apiFetch(`/api/hr/payrolls/generate?period=${selectedPeriod}`, {
          credentials: 'same-origin'
        });
        const payrollsData = payrollsRes.ok ? await payrollsRes.json() : [];
        if (outdated()) return;
        failed = !payrollsRes.ok;
        setPayrolls(payrollsData);
      } else {
        // Technician loads their own payroll
        const payrollsRes = await apiFetch(`/api/hr/payrolls/generate?period=${selectedPeriod}`, {
          credentials: 'same-origin'
        });
        const payrollsData = payrollsRes.ok ? await payrollsRes.json() : [];
        if (outdated()) return;
        failed = !payrollsRes.ok;
        setMyPayroll(payrollsData[0] ?? null);

        // Load Technician Incentives
        const incentivesRes = await apiFetch(`/api/hr/incentives?period=${selectedPeriod}`, {
          credentials: 'same-origin'
        });
        const incentivesData = incentivesRes.ok ? await incentivesRes.json() : [];
        if (outdated()) return;
        failed ||= !incentivesRes.ok;
        setMyIncentives(incentivesData);
      }
    } catch (err) {
      console.error('Failed to load HR data:', err);
      if (outdated()) return;
      failed = true;
      setPayrolls([]);
      setMyPayroll(null);
      setMyIncentives([]);
    } finally {
      if (!outdated()) {
        setLoading(false);
        setLoadError(failed ? t('Data gaji periode {selectedPeriod} gagal dimuat. Muat ulang halaman ini.', { selectedPeriod }) : '');
      }
    }
  };

  const handleUpdateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/hr/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(hrSettings)
      });
      if (res.ok) {
        const { slipsUpdated } = await res.json();
        alert(t('Pengaturan HR berhasil diperbarui!{disesuaikan}', { disesuaikan: slipsUpdated ? ` Potongan pada ${slipsUpdated} slip yang belum dibayar ikut disesuaikan.` : '' }));
        loadAllData();
      } else {
        const data = await res.json();
        alert(t(data.error || 'Gagal memperbarui pengaturan'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan sistem'));
    }
  };

  const handleOpenEditProfile = (staff: StaffMember) => {
    setEditingProfile(staff);
    setProfileForm({
      baseSalary: staff.payrollProfile?.baseSalary || 0,
      dailyAllowance: staff.payrollProfile?.dailyAllowance || 0,
      ticketIncentive: staff.payrollProfile?.ticketIncentive || 0,
      installIncentive: staff.payrollProfile?.installIncentive || 0
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile) return;
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/hr/payroll-profiles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          staffId: editingProfile.id,
          ...profileForm
        })
      });
      if (res.ok) {
        setEditingProfile(null);
        loadAllData();
      } else {
        const data = await res.json();
        alert(t(data.error || 'Gagal menyimpan profil gaji'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan sistem'));
    }
  };

  const handleGeneratePayroll = async () => {
    setGenerating(true);
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/hr/payrolls/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ period: selectedPeriod })
      });
      if (res.ok) {
        const { carried = [] } = await res.json() as { carried?: { name: string; amount: number }[] };
        if (carried.length > 0) {
          alert(t("Termasuk susulan bulan lalu (absensi dan insentif setelah gajinya dibayar):\n{n}", { n: carried.map((c) => `- ${c.name}: ${money(c.amount)}`).join('\n') }));
        }
        loadAllData();
      } else {
        const data = await res.json();
        alert(t(data.error || 'Gagal men-generate penggajian'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan'));
    } finally {
      setGenerating(false);
    }
  };

  const handleMarkAsPaid = async (payrollId: string) => {
    if (!hasSession()) return;

    if (!confirm(t('Apakah Anda yakin ingin menandai slip gaji ini sebagai Lunas (PAID)?'))) return;

    try {
      const res = await apiFetch('/api/hr/payrolls/generate', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: payrollId, status: 'PAID' })
      });
      if (res.ok) {
        loadAllData();
      } else {
        const data = await res.json();
        alert(t(data.error || 'Gagal mengubah status'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan'));
    }
  };

  const handleEditDeduction = (payroll: PayrollRecord) => {
    setEditingDeductionPayroll(payroll);
    setDeductionAmount(payroll.totalDeduction);
  };

  const handleSaveDeduction = async () => {
    if (!editingDeductionPayroll) return;
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/hr/payrolls/generate', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: editingDeductionPayroll.id, totalDeduction: deductionAmount })
      });
      if (res.ok) {
        setEditingDeductionPayroll(null);
        loadAllData();
      } else {
        const data = await res.json();
        alert(t(data.error || 'Gagal menyimpan potongan'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan'));
    }
  };

  const handlePrintPayslip = () => {
    window.print();
  };

  const loadOnMount = useEffectEvent(() => {
    const u = getUser();
    setUser(u);
  });
  useEffect(() => afterEffect(loadOnMount), []);
  const reloadOnUserSelectedPeriod = useEffectEvent(() => {
    if (!user) return;
    loadAllData();
  });
  useEffect(() => afterEffect(reloadOnUserSelectedPeriod), [user, selectedPeriod]);

  if (loading && !user) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="text-xl font-semibold mb-0.5">{t('Memuat data...')}</div>
          <div className="text-sm text-muted">{t('Harap tunggu sebentar')}</div>
        </div>
      </div>
    );
  }

  const isAdmin = can(user, Action.MANAGE_PAYROLL);

  return (
    <div className="payroll-page container-fluid" style={{ padding: '24px 0', animation: 'fadeIn 0.3s ease' }}>
      
      {/* Upper Filter & Month Selector */}
      <div className="card mb-6" style={{
        background: 'var(--glass-bg)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(255, 255, 255, 0.05)',
        borderRadius: '12px',
        padding: '16px 20px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '16px'
      }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>{t('💰 Modul HR, Penggajian & Insentif')}</h3>
          <p className="text-muted text-xs" style={{ margin: '4px 0 0 0' }}>{t('Kelola gaji, bonus SLA tiket, dan komisi instalasi lapangan.')}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <label className="text-sm" style={{ fontWeight: '500' }}>{t('Periode Bulan:')}</label>
          <input 
            type="month" 
            value={selectedPeriod} 
            onChange={(e) => setSelectedPeriod(e.target.value)}
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '6px',
              padding: '6px 12px',
              color: 'var(--text-primary)',
              outline: 'none'
            }}
          />
        </div>
      </div>

      <FormError message={loadError} />

      {isAdmin ? (
        /* ADMIN DASHBOARD VIEW */
        <div>
          {/* Navigation Tabs */}
          <div className="tab-menu" style={{ display: 'flex', gap: '12px', marginBottom: '20px' }}>
            <button 
              className={`btn ${activeTab === 'run' ? 'btn-primary' : 'btn-ghost'}`} 
              onClick={() => setActiveTab('run')}
            >
              {t('🔄 Bulanan & Gaji')}
            </button>
            <button 
              className={`btn ${activeTab === 'profiles' ? 'btn-primary' : 'btn-ghost'}`} 
              onClick={() => setActiveTab('profiles')}
            >
              {t('👷 Profil Gaji Staf')}
            </button>
            <button 
              className={`btn ${activeTab === 'settings' ? 'btn-primary' : 'btn-ghost'}`} 
              onClick={() => setActiveTab('settings')}
            >
              {t('⚙️ Pengaturan HR')}
            </button>
          </div>

          {activeTab === 'settings' && (
            <div className="card" style={{ maxWidth: '600px', margin: '0 auto', background: 'var(--bg-card)', padding: '24px', borderRadius: '12px' }}>
              <h4 style={{ margin: '0 0 16px 0', fontSize: '16px' }}>{t('Pengaturan Kebijakan HR & Gaji')}</h4>
              <form onSubmit={handleUpdateSettings}>
                <div className="form-group mb-4">
                  <label className="label text-sm mb-1 block">{t('Batas SLA Tiket Gangguan (Jam)')}</label>
                  <input 
                    type="number"
                    value={hrSettings.payrollTicketSlaHours}
                    onChange={(e) => setHrSettings({ ...hrSettings, payrollTicketSlaHours: parseInt(e.target.value) })}
                    className="form-control"
                    required
                    style={{ width: '100%' }}
                  />
                  <small className="text-muted text-xs">{t('Tiket gangguan yang diselesaikan dalam rentang jam ini akan mendapatkan insentif.')}</small>
                </div>
                
                <div className="form-group mb-4">
                  <label className="label text-sm mb-1 block">{t('Mode Perhitungan Uang Harian / Absensi')}</label>
                  <select 
                    value={hrSettings.payrollAttendanceMode}
                    onChange={(e) => setHrSettings({ ...hrSettings, payrollAttendanceMode: e.target.value })}
                    className="form-control"
                    style={{ width: '100%' }}
                  >
                    <option value="IN_ONLY">{t('Check-In Saja (Hadir bila melakukan masuk pagi)')}</option>
                    <option value="IN_AND_OUT">{t('Check-In & Check-Out (Hadir jika melakukan absensi masuk & pulang)')}</option>
                  </select>
                </div>

                <div className="form-group mb-6">
                  <label className="label text-sm mb-1 block">{t('Metode Potongan / Pajak Penghasilan')}</label>
                  <select 
                    value={hrSettings.payrollTaxDeduction}
                    onChange={(e) => setHrSettings({ ...hrSettings, payrollTaxDeduction: e.target.value })}
                    className="form-control"
                    style={{ width: '100%' }}
                  >
                    <option value="NONE">{t('Tidak Ada Potongan Otomatis')}</option>
                    <option value="PERCENTAGE">{t('Potongan PPH Otomatis (5% dari Gaji Pokok)')}</option>
                  </select>
                </div>

                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>{t('Simpan Pengaturan')}</button>
              </form>
            </div>
          )}

          {activeTab === 'profiles' && (
            <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
              <div className="table-responsive">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: '12px 8px' }}>{t('Karyawan')}</th>
                      <th style={{ padding: '12px 8px' }}>{t('Peran')}</th>
                      <th style={{ padding: '12px 8px' }}>{t('Gaji Pokok')}</th>
                      <th style={{ padding: '12px 8px' }}>{t('Uang Harian / Hari')}</th>
                      <th style={{ padding: '12px 8px' }}>{t('Komisi Tiket (SLA)')}</th>
                      <th style={{ padding: '12px 8px' }}>{t('Komisi Instalasi')}</th>
                      <th style={{ padding: '12px 8px', textAlign: 'center' }}>{t('Aksi')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffList.map(staff => (
                      <tr key={staff.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                        <td style={{ padding: '12px 8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            background: '#38bdf8',
                            color: '#0f172a',
                            fontWeight: 'bold',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '12px'
                          }}>
                            {staff.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: '600' }}>{staff.name}</div>
                            <div className="text-muted text-xs">@{staff.username}</div>
                          </div>
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <span className={`badge ${staff.role === 'admin' ? 'bg-danger' : staff.role === 'kasir' ? 'bg-primary' : 'bg-success'}`}>
                            {staff.role}
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px' }}>{money(staff.payrollProfile?.baseSalary || 0)}</td>
                        <td style={{ padding: '12px 8px' }}>{money(staff.payrollProfile?.dailyAllowance || 0)}</td>
                        <td style={{ padding: '12px 8px' }}>{money(staff.payrollProfile?.ticketIncentive || 0)}</td>
                        <td style={{ padding: '12px 8px' }}>{money(staff.payrollProfile?.installIncentive || 0)}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                          <button 
                            className="btn btn-outline btn-xs"
                            onClick={() => handleOpenEditProfile(staff)}
                          >
                            {t('✏️ Atur Gaji')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Edit Modal (Overlaid card inside page) */}
              {editingProfile && (
                <div style={{
                  position: 'fixed',
                  top: 0, left: 0, right: 0, bottom: 0,
                  background: 'rgba(0,0,0,0.6)',
                  zIndex: 1000,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '20px'
                }}>
                  <div className="card" style={{ background: 'var(--bg-card)', width: '100%', maxWidth: '480px', padding: '24px', borderRadius: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
                      <h4 style={{ margin: 0 }}>{t('Pengaturan Profil Gaji: {name}', { name: editingProfile.name })}</h4>
                      <button className="text-muted" style={{ background: 'none', border: 'none', fontSize: '20px' }} onClick={() => setEditingProfile(null)}>×</button>
                    </div>
                    <form onSubmit={handleSaveProfile}>
                      <div className="form-group mb-3">
                        <label className="text-xs mb-1 block">{t('Gaji Pokok ({moneySymbol})', { moneySymbol: moneySymbol() })}</label>
                        <MoneyInput
                          value={profileForm.baseSalary}
                          onChange={(amount) => setProfileForm({ ...profileForm, baseSalary: Number(amount) })}
                          className="form-control"
                          required
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="form-group mb-3">
                        <label className="text-xs mb-1 block">{t('Uang Harian / Hari Kehadiran ({moneySymbol})', { moneySymbol: moneySymbol() })}</label>
                        <MoneyInput
                          value={profileForm.dailyAllowance}
                          onChange={(amount) => setProfileForm({ ...profileForm, dailyAllowance: Number(amount) })}
                          className="form-control"
                          required
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="form-group mb-3">
                        <label className="text-xs mb-1 block">{t('Insentif Per Tiket Selesai (SLA) ({moneySymbol})', { moneySymbol: moneySymbol() })}</label>
                        <MoneyInput
                          value={profileForm.ticketIncentive}
                          onChange={(amount) => setProfileForm({ ...profileForm, ticketIncentive: Number(amount) })}
                          className="form-control"
                          required
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div className="form-group mb-5">
                        <label className="text-xs mb-1 block">{t('Insentif Per Pelanggan Baru (Instalasi) ({moneySymbol})', { moneySymbol: moneySymbol() })}</label>
                        <MoneyInput
                          value={profileForm.installIncentive}
                          onChange={(amount) => setProfileForm({ ...profileForm, installIncentive: Number(amount) })}
                          className="form-control"
                          required
                          style={{ width: '100%' }}
                        />
                      </div>
                      <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>{t('Simpan Konfigurasi')}</button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'run' && (
            <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h4 style={{ margin: 0, fontSize: '16px' }}>{t('Daftar Penggajian Staf Periode {selectedPeriod}', { selectedPeriod })}</h4>
                <button 
                  className="btn btn-primary" 
                  onClick={handleGeneratePayroll}
                  disabled={generating}
                >
                  {generating ? t('Memproses...') : t('🔄 Hitung & Generate Gaji')}
                </button>
              </div>

              {payrolls.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>
                  <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
                  <div>{t('Belum ada draf gaji untuk periode ini. Silakan klik ”Hitung & Generate Gaji” di atas.')}</div>
                </div>
              ) : (
                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '12px 8px' }}>{t('Karyawan')}</th>
                        <th style={{ padding: '12px 8px' }}>{t('Gaji Pokok')}</th>
                        <th style={{ padding: '12px 8px' }}>{t('Uang Harian')}</th>
                        <th style={{ padding: '12px 8px' }}>{t('Komisi Lapangan')}</th>
                        <th style={{ padding: '12px 8px' }}>{t('Potongan/Pajak')}</th>
                        <th style={{ padding: '12px 8px' }}>{t('Gaji Bersih (Net)')}</th>
                        <th style={{ padding: '12px 8px', textAlign: 'center' }}>{t('Status')}</th>
                        <th style={{ padding: '12px 8px', textAlign: 'center' }}>{t('Aksi')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payrolls.map(pay => (
                        <tr key={pay.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                          <td style={{ padding: '12px 8px' }}>
                            <div style={{ fontWeight: '600' }}>{pay.staff?.name}</div>
                            <div className="text-muted text-xs">{pay.staff?.role}</div>
                          </td>
                          <td style={{ padding: '12px 8px' }}>{money(pay.baseSalary)}</td>
                          <td style={{ padding: '12px 8px' }}>{money(pay.totalAllowance)}</td>
                          <td style={{ padding: '12px 8px' }}>{money(pay.totalIncentive)}</td>
                          <td style={{ padding: '12px 8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <span>{money(pay.totalDeduction)}</span>
                              {pay.status === 'DRAFT' && (
                                <button 
                                  onClick={() => handleEditDeduction(pay)}
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '12px' }}
                                  title={t('Edit Potongan/Pajak')}
                                >
                                  ✏️
                                </button>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '12px 8px', fontWeight: 'bold', color: '#10b981' }}>{money(pay.netSalary)}</td>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            <span className={`badge ${pay.status === 'PAID' ? 'bg-success' : 'bg-warning'}`}>
                              {pay.status === 'PAID' ? t('Lunas (PAID)') : t('Draft')}
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            {pay.status === 'DRAFT' ? (
                              <button 
                                className="btn btn-outline btn-xs"
                                onClick={() => handleMarkAsPaid(pay.id)}
                              >
                                {t('✅ Tandai Lunas')}
                              </button>
                            ) : (
                              <span className="text-muted text-xs">{t('Selesai')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Edit Deduction Modal */}
              {editingDeductionPayroll && (
                <div style={{
                  position: 'fixed',
                  top: 0, left: 0, right: 0, bottom: 0,
                  background: 'rgba(0,0,0,0.6)',
                  zIndex: 1000,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '20px'
                }}>
                  <div className="card" style={{ background: 'var(--bg-card)', width: '100%', maxWidth: '380px', padding: '24px', borderRadius: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
                      <h4 style={{ margin: 0 }}>{t('Edit Potongan: {name}', { name: editingDeductionPayroll.staff?.name })}</h4>
                      <button className="text-muted" style={{ background: 'none', border: 'none', fontSize: '20px' }} onClick={() => setEditingDeductionPayroll(null)}>×</button>
                    </div>
                    <div className="form-group mb-5">
                      <label className="text-xs mb-1 block">{t('Jumlah Potongan / Pajak ({moneySymbol})', { moneySymbol: moneySymbol() })}</label>
                      <MoneyInput
                        value={deductionAmount}
                        onChange={(amount) => setDeductionAmount(Number(amount))}
                        className="form-control"
                        required
                        style={{ width: '100%' }}
                      />
                    </div>
                    <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={handleSaveDeduction}>{t('Simpan Potongan')}</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* TECHNICIAN SELF-SERVICE VIEW */
        <div className="technician-view">
          {!myPayroll ? (
            <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
              <h4>{t('Data Gaji Belum Dibuat')}</h4>
              <p className="text-xs">{t('Slip gaji untuk periode bulan ini belum di-generate oleh admin HR.')}</p>
            </div>
          ) : (
            <div>
              {/* Printable Payslip Container */}
              <div id="payslip-printable" className="card print-area mb-6" style={{
                background: 'var(--bg-card)',
                borderRadius: '12px',
                padding: '24px',
                border: '1px solid var(--border-color)',
                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '16px', marginBottom: '20px' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '18px', fontWeight: 'bold' }}>{t('SLIP GAJI KARYAWAN')}</h4>
                    <span className="text-xs text-muted">{t('Periode: {period}', { period: formatPeriodIndonesian(myPayroll.period) })}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`badge ${myPayroll.status === 'PAID' ? 'bg-success' : 'bg-warning'}`}>
                      {myPayroll.status === 'PAID' ? t('LUNAS / PAID') : t('PENDING DRAF')}
                    </span>
                    <div className="text-xs text-muted" style={{ marginTop: '4px' }}>{user?.tenantName || t('Light.Bill')}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 mb-6" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
                  <div>
                    <span className="text-xs text-muted block">{t('Nama Karyawan')}</span>
                    <strong className="text-sm block">{user?.name}</strong>
                    <span className="text-xs block text-muted" style={{ textTransform: 'capitalize' }}>{t('Jabatan: {role}', { role: user?.role ?? '-' })}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="text-xs text-muted block">{t('ID Karyawan')}</span>
                    <strong className="text-sm block">#{myPayroll.staffId.slice(-8).toUpperCase()}</strong>
                  </div>
                </div>

                <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '12px' }}>
                  <h5 style={{ margin: 0, fontSize: '14px', fontWeight: 'bold', color: 'var(--text-secondary)' }}>{t('RINCIAN GAJI & PENERIMAAN')}</h5>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="text-sm">{t('Gaji Pokok')}</span>
                    <span className="text-sm">{money(myPayroll.baseSalary)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="text-sm">{t('Uang Harian / Uang Makan')}</span>
                    <span className="text-sm">{money(myPayroll.totalAllowance)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="text-sm">{t('Insentif & Komisi Lapangan')}</span>
                    <span className="text-sm" style={{ color: '#10b981' }}>+ {money(myPayroll.totalIncentive)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '10px' }}>
                    <span className="text-sm">{t('Potongan Pajak / Lain-lain')}</span>
                    <span className="text-sm" style={{ color: '#ef4444' }}>- {money(myPayroll.totalDeduction)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px' }}>
                    <strong className="text-base">{t('Gaji Bersih Diterima (Net)')}</strong>
                    <strong className="text-base" style={{ color: '#10b981', fontSize: '18px' }}>{money(myPayroll.netSalary)}</strong>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px' }}>
                  <button className="btn btn-outline btn-sm no-print" onClick={handlePrintPayslip}>{t('🖨️ Cetak / Unduh Slip Gaji')}</button>
                </div>
              </div>

              {/* Field Incentives Table */}
              <div className="card" style={{
                background: 'var(--bg-card)',
                borderRadius: '12px',
                padding: '20px',
                border: '1px solid var(--border-color)'
              }}>
                <h4 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 'bold' }}>{t('📋 Rincian Pekerjaan Lapangan & Komisi')}</h4>
                
                {myIncentives.length === 0 ? (
                  <p className="text-muted text-xs">{t('Belum ada komisi/insentif yang tercatat untuk pekerjaan lapangan bulan ini.')}</p>
                ) : (
                  <div className="table-responsive">
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                          <th style={{ padding: '8px' }}>{t('Tanggal')}</th>
                          <th style={{ padding: '8px' }}>{t('Tipe Pekerjaan')}</th>
                          <th style={{ padding: '8px' }}>{t('ID Referensi')}</th>
                          <th style={{ padding: '8px', textAlign: 'right' }}>{t('Nilai Komisi')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {myIncentives.map(item => (
                          <tr key={item.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                            <td style={{ padding: '8px' }}>{date(item.createdAt)}</td>
                            <td style={{ padding: '8px' }}>
                              <span className={`badge ${item.type === 'TICKET_RESOLVED' ? 'bg-primary' : 'bg-success'}`}>
                                {item.type === 'TICKET_RESOLVED' ? t('SLA Trouble Ticket') : item.type === 'COLLECTION' ? t('Komisi Penagihan') : t('Registrasi Pelanggan Baru')}
                              </span>
                            </td>
                            <td style={{ padding: '8px' }}>
                              <code className="text-xs">{item.referenceId.slice(-8).toUpperCase()}</code>
                            </td>
                            <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold', color: '#10b981' }}>
                              {money(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      
    </div>
  );
}
