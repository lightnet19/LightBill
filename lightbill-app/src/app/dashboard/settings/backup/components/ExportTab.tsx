'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState } from 'react';
import { Download, Calendar, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const AVAILABLE_MODULES = [
  { id: 'routers', label: 'Data Router MikroTik', desc: 'Informasi konfigurasi router & VPN' },
  { id: 'packages', label: 'Master Paket Layanan', desc: 'Daftar paket internet PPPoE/Hotspot & harga' },
  { id: 'staff', label: 'Akun Staf / Karyawan', desc: 'Daftar staf, peran, & kredensial login' },
  { id: 'customers', label: 'Data Pelanggan', desc: 'Detail profil pelanggan, status isolir, IP, MAC' },
  { id: 'invoices', label: 'Tagihan & Invoice', desc: 'Riwayat tagihan bulanan dan status pembayaran' },
  { id: 'expenses', label: 'Log Pengeluaran (Expense)', desc: 'Pencatatan kas keluar operasional ISP' },
];

export default function ExportTab() {
  const { t } = useLanguage();
  const [selectedModules, setSelectedModules] = useState<string[]>(
    AVAILABLE_MODULES.map(m => m.id)
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [includeStaffPasswords, setIncludeStaffPasswords] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleToggleModule = (id: string) => {
    if (selectedModules.includes(id)) {
      setSelectedModules(selectedModules.filter(m => m !== id));
    } else {
      setSelectedModules([...selectedModules, id]);
    }
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedModules(AVAILABLE_MODULES.map(m => m.id));
    } else {
      setSelectedModules([]);
    }
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModules.length === 0) {
      setError(t('Pilih minimal satu modul untuk diekspor.'));
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await apiFetch('/api/backup/export', {
        method: 'POST',
        body: JSON.stringify({
          modules: selectedModules,
          includeStaffPasswords,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Ekspor gagal dilakukan');
      }

      // Read ZIP content as blob and download it
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `lnb-backup-${dateStr}.zip`;
      document.body.appendChild(a);
      a.click();
      
      window.URL.revokeObjectURL(url);
      a.remove();

      setSuccess(t('Backup berhasil diekspor dan diunduh!'));
    } catch (err) {
      console.error(err);
      setError(errorMessage(err) || t('Terjadi kesalahan sistem saat melakukan ekspor.'));
    } finally {
      setLoading(false);
    }
  };

  const allSelected = selectedModules.length === AVAILABLE_MODULES.length;

  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <div className="card-header">
        <div>
          <div className="font-semibold" style={{ fontSize: 14 }}>{t('Konfigurasi Ekspor Backup')}</div>
          <div className="text-xs text-muted">{t('Pilih modul data yang ingin dicadangkan menjadi format CSV di dalam ZIP')}</div>
        </div>
      </div>

      <div className="card-body">
        {error && <div className="alert alert-error mb-4">⚠️ {t(error)}</div>}
        {success && <div className="alert alert-success mb-4">✅ {success}</div>}

        <form onSubmit={handleExport} className="space-y-5">
          {/* Master Select All Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--bg-input)' }}>
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                id="select-all-modules"
                checked={allSelected}
                onChange={e => handleSelectAll(e.target.checked)}
                style={{ width: 16, height: 16, cursor: 'pointer', accentColor: 'var(--primary)' }}
              />
              <label htmlFor="select-all-modules" className="font-semibold cursor-pointer" style={{ fontSize: 13 }}>
                {t('Pilih Semua Modul Data')}
              </label>
            </div>
            <span className="text-xs text-muted">{t('{n} dari {n2} modul terpilih', { n: selectedModules.length, n2: AVAILABLE_MODULES.length })}</span>
          </div>

          {/* Module List Grid */}
          <div className="grid grid-cols-2 gap-3" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {AVAILABLE_MODULES.map(mod => {
              const isChecked = selectedModules.includes(mod.id);
              return (
                <div
                  key={mod.id}
                  onClick={() => handleToggleModule(mod.id)}
                  className="flex items-start gap-3 p-4 rounded-lg cursor-pointer transition-all"
                  style={{
                    border: isChecked ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                    background: isChecked ? 'rgba(var(--primary-rgb), 0.03)' : 'transparent',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}} // Handled by div click
                    style={{ width: 16, height: 16, marginTop: 2, cursor: 'pointer', accentColor: 'var(--primary)' }}
                  />
                  <div>
                    <div className="font-semibold text-sm">{t(mod.label)}</div>
                    <div className="text-xs text-muted mt-0.5">{t(mod.desc)}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="divider" />

          {/* Date Filter Range */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5">
              <Calendar size={14} style={{ color: 'var(--primary)' }} />
              <span className="font-semibold text-sm">{t('Filter Rentang Waktu (Opsional)')}</span>
            </div>
            <p className="text-xs text-muted">
              {t('Penyaringan tanggal hanya diterapkan pada modul')}{' '}<strong>{t('Tagihan & Invoice')}</strong>{' '}{t('serta')}{' '}<strong>{t('Log Pengeluaran (Expense)')}</strong>{t('. Modul lain akan tetap diekspor secara utuh.')}
            </p>
            <div className="grid grid-cols-2 gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="form-group mb-0">
                <label className="form-label">{t('Tanggal Mulai')}</label>
                <input
                  type="date"
                  className="form-control"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                />
              </div>
              <div className="form-group mb-0">
                <label className="form-label">{t('Tanggal Akhir')}</label>
                <input
                  type="date"
                  className="form-control"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="info-panel flex items-start gap-2" style={{ borderLeft: '3px solid var(--warning)' }}>
            <ShieldAlert size={16} className="text-warning" style={{ flexShrink: 0, marginTop: 1 }} />
            <p className="text-xs text-muted leading-relaxed">
              {t('Arsip cadangan (backup) ini berisi data sensitif seperti detail tagihan, nama pelanggan, hingga kata sandi PPPoE. Mohon simpan berkas ZIP di tempat yang aman dan jangan disebarluaskan.')}
            </p>
          </div>

          {selectedModules.includes('staff') && (
            <label className="flex items-start gap-2 text-xs" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeStaffPasswords}
                onChange={e => setIncludeStaffPasswords(e.target.checked)}
                style={{ marginTop: 2, accentColor: 'var(--primary)' }}
              />
              <span className="text-muted leading-relaxed">
                {t('Sertakan password karyawan (hash) agar akun bisa dipulihkan apa adanya. Hanya owner yang dapat memakai opsi ini; tanpa opsi ini akun hasil restore harus diberi password baru.')}
              </span>
            </label>
          )}

          {/* Export Action */}
          <div className="flex justify-end pt-3">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || selectedModules.length === 0}
              style={{ minWidth: 200, gap: 8 }}
            >
              {loading ? (
                <>
                  <div className="spinner spinner-sm" />
                  {t('Mengunduh Backup...')}
                </>
              ) : (
                <>
                  <Download size={16} />
                  {t('Ekspor & Unduh ZIP')}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
